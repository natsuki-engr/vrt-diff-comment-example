import { summarize } from './changes.ts'
import { revisionImageUrl, type RevisionSources } from './layout.ts'
import { buildTable, pageRange, type ReportEntry } from './report.ts'

export const COMMENT_MARKER = '<!-- vrt-diff-comment -->'

/** コメントに画像を載せる最大件数。これを超える分は全件のレポートで確認してもらう */
export const MAX_COMMENT_IMAGES = 4

/** レポート（artifact）のページ。`number` はartifactの番号 */
export type ReportLink = { page: number; number: number; url: string }

type BuildOptions = RevisionSources & {
  entries: ReportEntry[]
  /** 差分画像（添付）のURL。キーは元のパス */
  diffUrls: ReadonlyMap<string, string>
  /** 公開できたレポートのページ。公開に失敗した場合は空 */
  reportLinks: ReportLink[]
  maxImages?: number
}

const footer = (headSha: string): string =>
  `<sub>コミット ${headSha.slice(0, 12)} 時点。画像・レポートはこのリポジトリへのアクセス権があり、GitHubにログインしているユーザーだけが表示できます。レポートはPRの Artifacts タブにあり、表示するには Feature preview で「Pull Request Artifacts」を有効にしてください。</sub>`

const reportSection = ({ entries, reportLinks, maxImages = MAX_COMMENT_IMAGES }: BuildOptions): string[] => {
  const total = entries.length
  const omitted = total - maxImages
  if (reportLinks.length === 0) {
    return omitted > 0 ? ['', `ほか ${omitted} 件は画像を省略しています（レポートを作成できませんでした）。`] : []
  }

  const links = reportLinks.map(({ page, url }) => {
    const { from, to } = pageRange(total, page)

    return `- [${from}〜${to} 件目](${url})`
  })

  return ['', omitted > 0 ? `ほか ${omitted} 件は画像を省略しています。全 ${total} 件はレポートで確認できます:` : 'レポート:', ...links]
}

/** 差分画像が10MBを超えて添付できなかった変更の件数を知らせる（コメントに載せない分も含めて、見落とさないように） */
const oversizedNotice = (entries: ReportEntry[]): string[] => {
  const count = entries.filter(entry => entry.diffTooLarge !== undefined).length

  return count === 0 ? [] : [`⚠️ ${count} 件は差分画像が10MBを超えるため、差分画像を添付できませんでした（before / after は確認できます）。`, '']
}

export const buildCommentBody = (options: BuildOptions): string => {
  const { headSha, entries, diffUrls, maxImages = MAX_COMMENT_IMAGES } = options
  const counts = summarize(entries)
  const table = buildTable(entries.slice(0, maxImages), (entry, side) => (side === 'diff' ? diffUrls.get(entry.path)! : revisionImageUrl(options, side, entry.path)))

  return [
    COMMENT_MARKER,
    '## UIの変更（VRTスナップショット）',
    `変更 ${entries.length} 件（追加 ${counts.added} / 変更 ${counts.modified} / 削除 ${counts.deleted}）`,
    '',
    ...oversizedNotice(entries),
    ...table,
    ...reportSection(options),
    '',
    footer(headSha),
  ].join('\n')
}

export const buildNoChangeBody = (headSha: string): string =>
  [COMMENT_MARKER, '## UIの変更（VRTスナップショット）', 'スナップショット画像の変更はありません。', '', `<sub>コミット ${headSha.slice(0, 12)} 時点</sub>`].join('\n')
