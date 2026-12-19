import { artifactUrl, attachedUrls, MAX_ATTACHMENT_BYTES, reportName, reportPage, type ArtifactClient, type Attachment } from './artifacts.ts'
import type { ChangedImage } from './changes.ts'
import { buildCommentBody, buildNoChangeBody, type ReportLink } from './comment-body.ts'
import type { DiffInput } from './diff.ts'
import { requestOk, type GitHubApi } from './github-api.ts'
import { displayWidths, pngWidth } from './layout.ts'
import { findMarkerComment, updateCommentIfExists, upsertComment } from './pr-comment.ts'
import { buildReportPage, pageRange, reportPageCount, type ReportEntry } from './report.ts'

type SyncOptions = {
  api: GitHubApi
  /** PR artifacts（レポートと差分画像）の操作 */
  artifacts: ArtifactClient
  repository: string
  pullNumber: number
  /** PRのHEADのSHA。after の画像のURL、コメントの「何時点か」に使う */
  headSha: string
  /** base とのマージベースのコミットSHA。before の画像のURLに使う */
  baseSha: string
  /** 比較に使ったbaseブランチ名（例: production）。現在のPRのbaseと違えば、古い比較として書き込まない */
  baseBranch: string
  changes: ChangedImage[]
  readBefore: (path: string) => Uint8Array
  readAfter: (path: string) => Uint8Array
  /** 変更（modified）の画像から差分画像（元のパス → PNG）を作る。reg-cli が必要なので、テストでは差し替える */
  generateDiffs: (inputs: DiffInput[]) => Map<string, Uint8Array>
}

type LoadedChange = { change: ChangedImage; before?: Uint8Array; after?: Uint8Array }

const load = ({ changes, readBefore, readAfter }: SyncOptions): LoadedChange[] =>
  changes.map(change => ({
    change,
    before: change.kind === 'added' ? undefined : readBefore(change.path),
    after: change.kind === 'deleted' ? undefined : readAfter(change.path),
  }))

type Diffs = {
  /** 差分画像（元のパス → PNG）。添付できる大きさのものだけ */
  images: Map<string, Uint8Array>
  /** 添付できない大きさ（10MB超）の差分画像の、元のパス → バイト数。レポートに「大きすぎて添付できない」と書く */
  oversized: Map<string, number>
}

const splitOversized = (generated: Map<string, Uint8Array>): Diffs => {
  const oversized = new Map([...generated].filter(([, content]) => content.byteLength > MAX_ATTACHMENT_BYTES).map(([path, content]) => [path, content.byteLength] as const))
  oversized.forEach((bytes, path) => console.warn(`差分画像が大きすぎて添付できないため、差分なしにします: ${path} (${bytes} バイト)`))

  return { images: new Map([...generated].filter(([path]) => !oversized.has(path))), oversized }
}

/** 差分画像を作る。失敗してもbefore/afterのコメントは出したいので、警告だけ出して差分なしで続ける */
const diffsFor = (loaded: LoadedChange[], generateDiffs: SyncOptions['generateDiffs']): Diffs => {
  const inputs = loaded.flatMap(({ change, before, after }) => (change.kind === 'modified' ? [{ path: change.path, before: before!, after: after! }] : []))
  try {
    return splitOversized(generateDiffs(inputs))
  } catch (error) {
    console.warn('差分画像の生成に失敗したため、差分なしでコメントします', error)

    return { images: new Map(), oversized: new Map() }
  }
}

/** 表示幅は、before・after・diff それぞれの原寸から決める（共通の縮小率） */
const toEntry = ({ change, before, after }: LoadedChange, { images, oversized }: Diffs): ReportEntry => {
  const diffImage = images.get(change.path)
  const tooLarge = oversized.get(change.path)

  return {
    ...change,
    widths: displayWidths({
      ...(before && { before: pngWidth(before) }),
      ...(after && { after: pngWidth(after) }),
      ...(diffImage && { diff: pngWidth(diffImage) }),
    }),
    diff: diffImage !== undefined,
    ...(tooLarge !== undefined && { diffTooLarge: tooLarge }),
  }
}

type Published = { diffUrls: Map<string, string>; links: ReportLink[] }

/**
 * レポートをPR artifactsに、50件ごとのページ（`vrt-report-<ページ>`）として公開する。
 * `--attach` が本文の相対パスを書き換えるのは Markdown の画像記法だけで、幅を指定する HTML の `<img>` は書き換えない。
 * そこで、ページごとに2回公開する: ①差分画像を画像記法だけの本文で添付してURLを得る → ②そのURLを `<img>` に入れた本文で同じ名前を更新する。
 * 失敗した場合は例外を投げる（呼び出し側で、差分画像なしのコメントに切り替える）。
 */
const publishReports = async (options: SyncOptions, entries: ReportEntry[], diffs: Map<string, Uint8Array>): Promise<Published> => {
  const { api, artifacts, repository, pullNumber, baseSha, headSha } = options
  const diffUrls = new Map<string, string>()
  const links: ReportLink[] = []
  const pageCount = reportPageCount(entries.length)

  for (let page = 1; page <= pageCount; page += 1) {
    const { from, to } = pageRange(entries.length, page)
    const name = reportName(page)
    const withDiff = entries.slice(from - 1, to).filter(entry => entry.diff)
    const attachments: Attachment[] = withDiff.map((entry, index) => ({ file: `diff-${index}.png`, alt: `diff-${index}`, content: diffs.get(entry.path)! }))

    if (attachments.length > 0) {
      const seed = artifacts.publish({ name, body: attachments.map(({ file, alt }) => `![${alt}](${file})`).join('\n\n'), attachments })
      const { artifact } = (await requestOk(api, 'GET', `/pulls/${pullNumber}/artifacts/${seed}`)) as { artifact: { body: string } }
      const urls = attachedUrls(artifact.body)
      withDiff.forEach((entry, index) => {
        const url = urls.get(`diff-${index}`)
        if (url === undefined) {
          throw new Error(`添付した差分画像のURLが本文にありません: ${entry.path}`)
        }
        diffUrls.set(entry.path, url)
      })
    }

    const number = artifacts.publish({ name, body: buildReportPage(entries, page, { repository, baseSha, headSha }, path => diffUrls.get(path)!) })
    links.push({ page, number, url: artifactUrl(repository, pullNumber, number) })
  }

  return { diffUrls, links }
}

/** 公開しなくなったページ（変更が減って、ページ数が減った）のレポートを削除する。`keepPages` ページより後ろが対象 */
const removeStaleReports = (artifacts: ArtifactClient, keepPages: number): void => {
  const stale = artifacts.list().filter(({ name }) => (reportPage(name) ?? 0) > keepPages)
  artifacts.remove(stale.map(({ number }) => number))
}

export type SyncResult = 'synced' | 'skipped-closed' | 'skipped-stale'

type PullRequestResponse = { state: string; head: { sha: string }; base: { ref: string } }

/**
 * ジョブの再実行では元のイベントの内容（古いHEAD、クローズ前のaction）が使われる。
 * 古い実行がartifactやコメントを古い比較で上書きしないよう、書き込む前に現在のPRを確認する。
 */
const checkCurrentPullRequest = async (api: GitHubApi, pullNumber: number, headSha: string, baseBranch: string): Promise<SyncResult> => {
  const pull = (await requestOk(api, 'GET', `/pulls/${pullNumber}`)) as PullRequestResponse
  if (pull.state !== 'open') {
    return 'skipped-closed'
  }

  return pull.head.sha === headSha && pull.base.ref === baseBranch ? 'synced' : 'skipped-stale'
}

/** 失敗しても、コメントは出したい。公開できなかったときは、差分画像なし・レポートなしにする */
const tryPublishReports = async (options: SyncOptions, entries: ReportEntry[], diffs: Map<string, Uint8Array>): Promise<Published & { entries: ReportEntry[] }> => {
  let published: Published
  try {
    published = await publishReports(options, entries, diffs)
  } catch (error) {
    console.warn('レポート（PR artifacts）の公開に失敗したため、差分画像・レポートなしでコメントします', error)

    return { diffUrls: new Map(), links: [], entries: entries.map(entry => ({ ...entry, diff: false })) }
  }

  // 古いページの削除に失敗しても、公開できたレポートへのリンクと差分画像は捨てない
  try {
    removeStaleReports(options.artifacts, reportPageCount(entries.length))
  } catch (error) {
    console.warn('古いレポートの削除に失敗しました', error)
  }

  return { ...published, entries }
}

/**
 * 変更画像のレポート（差分画像つき）をPR artifactsに公開し、PRコメントを作成・上書きする。変更がなければ既存コメントだけ「変更なし」にして、古いレポートを削除する。
 * PRがクローズ済み、またはHEAD・baseが比較に使ったものと違う場合は、何も書き込まない。
 * レポートはPRをクローズしても残す（マージされたPRの記録として）。
 */
export const syncPullRequest = async (options: SyncOptions): Promise<SyncResult> => {
  const { api, artifacts, repository, pullNumber, headSha, baseSha, baseBranch, changes } = options

  const current = await checkCurrentPullRequest(api, pullNumber, headSha, baseBranch)
  if (current !== 'synced') {
    return current
  }

  if (changes.length === 0) {
    // 以前の同期でコメントを出していた場合だけ、古いレポートを片付ける（変更のないPRの大半では、ghを呼ばない）
    if (await findMarkerComment(api, pullNumber)) {
      try {
        removeStaleReports(artifacts, 0)
      } catch (error) {
        console.warn('古いレポートの削除に失敗しました', error)
      }
    }
    await updateCommentIfExists(api, pullNumber, buildNoChangeBody(headSha))

    return 'synced'
  }

  const loaded = load(options)
  const diffs = diffsFor(loaded, options.generateDiffs)
  const published = await tryPublishReports(options, loaded.map(item => toEntry(item, diffs)), diffs.images)

  await upsertComment(api, pullNumber, buildCommentBody({ repository, baseSha, headSha, entries: published.entries, diffUrls: published.diffUrls, reportLinks: published.links }))

  return 'synced'
}
