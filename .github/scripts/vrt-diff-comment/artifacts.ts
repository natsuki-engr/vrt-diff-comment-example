import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** レポートのartifactの名前: ページごとに `vrt-report-<ページ番号>` */
export const reportName = (page: number): string => `vrt-report-${page}`

const REPORT_NAME = /^vrt-report-(\d+)$/

/** レポートのartifactの名前からページ番号を読む。レポート以外のartifactなら null */
export const reportPage = (name: string): number | null => {
  const match = REPORT_NAME.exec(name)

  return match ? Number(match[1]) : null
}

export const artifactUrl = (repository: string, pullNumber: number, number: number): string => `https://github.com/${repository}/pull/${pullNumber}/artifacts/${number}`

/** 添付できる画像1枚の最大サイズ（`gh pr-artifact publish --attach` の上限は 10.0 MB） */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024

/** 1回の publish で添付できる最大枚数（`--attach` は50個まで） */
export const MAX_ATTACHMENTS = 50

export type Attachment = { file: string; alt: string; content: Uint8Array }

export type ArtifactClient = {
  /** 同じ名前のartifactがあれば新しいバージョンにする。添付画像は、本文の `![alt](file)` がアップロード先のURLに置き換わる。artifactの番号を返す */
  publish: (options: { name: string; body: string; attachments?: Attachment[] }) => number
  list: () => { number: number; name: string }[]
  remove: (numbers: number[]) => void
}

/** `gh` を実行して標準出力を返す。`cwd` に、本文と添付画像のファイルを置く */
export type RunGh = (args: string[], cwd: string) => string

const runGh: RunGh = (args, cwd) => execFileSync('gh', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })

/** `publish` の出力は、タブ区切りで `created|updated|failed <番号> <名前> <ファイル> [エラー]` */
const parsePublished = (output: string): number => {
  const [status, number, , , error] = output.trim().split('\t')
  if (status === 'failed' || !/^\d+$/.test(number ?? '')) {
    throw new Error(`gh pr-artifact publish に失敗しました: ${error ?? output.trim()}`)
  }

  return Number(number)
}

/**
 * PR artifacts（public preview）を `gh pr-artifact` 拡張で操作する。
 * `headSha`（比較に使ったPRのHEAD）を、公開する版の紐づけに明示する。省略すると公開時点のHEADに紐づき、比較後にPRが進むと古い比較が新しいコミットのものになる。
 */
export const createGhArtifactClient = (repository: string, pullNumber: number, headSha: string, run: RunGh = runGh): ArtifactClient => ({
  publish: ({ name, body, attachments = [] }) => {
    const dir = mkdtempSync(join(tmpdir(), 'vrt-artifact-'))
    try {
      writeFileSync(join(dir, 'report.md'), body)
      attachments.forEach(({ file, content }) => writeFileSync(join(dir, file), content))
      const attach = attachments.flatMap(({ file, alt }) => ['--attach', `${file}#${alt}`])

      return parsePublished(run(['pr-artifact', 'publish', '-R', repository, String(pullNumber), `report.md#${name}`, '--commit', headSha, ...attach], dir))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
  list: () =>
    // 既定では現在のHEADの版だけが出るため、古いコミットにだけあるレポートも削除できるよう、全コミットの最新版を一覧にする
    run(['pr-artifact', 'list', '-R', repository, String(pullNumber), '--commit', 'all'], process.cwd())
      .split('\n')
      .filter(line => line.trim() !== '')
      .map(line => {
        const [number, name] = line.split('\t')

        return { number: Number(number), name }
      }),
  remove: numbers => {
    if (numbers.length > 0) {
      run(['pr-artifact', 'delete', '-R', repository, String(pullNumber), ...numbers.map(String), '--yes'], process.cwd())
    }
  },
})

/** 添付後の本文から、`![<alt>](<URL>)` の alt → アップロード先のURL を読む */
export const attachedUrls = (body: string): Map<string, string> => new Map([...body.matchAll(/!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)/g)].map(([, alt, url]) => [alt, url]))
