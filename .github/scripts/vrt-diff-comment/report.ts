import { summarize, type ChangedImage, type ChangeKind } from './changes.ts'
import { MAX_DISPLAY_WIDTH, revisionImageUrl, type RevisionSources, type Side } from './layout.ts'

/** 表示用の変更情報。`widths` は画像ごとの表示幅（px）、`diff` は差分画像があるかどうか、`diffTooLarge` は添付できない大きさの差分画像のバイト数 */
export type ReportEntry = ChangedImage & { widths: Partial<Record<Side, number>>; diff: boolean; diffTooLarge?: number }

export const KIND_LABEL: Record<ChangeKind, string> = {
  added: '追加',
  modified: '変更',
  deleted: '削除',
}

/** HTMLとMarkdownの特殊文字をエスケープする。`__screenshots__` の `__` が太字になったり、表の `|` が列の区切りになったりしないようにする */
const escapeHtml = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('|', '&#124;').replaceAll('_', '&#95;').replaceAll('*', '&#42;')

const hasImage = (entry: ReportEntry, side: Side): boolean => {
  if (side === 'diff') {
    return entry.diff
  }

  return side === 'before' ? entry.kind !== 'added' : entry.kind !== 'deleted'
}

/** 画像がない欄の表示。変更なのに差分画像がない場合は、ピクセルが同一などで差分が作られなかったことを示す */
const megabytes = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1)

const emptyCell = (entry: ReportEntry, side: Side): string => {
  if (side !== 'diff') {
    return '（なし）'
  }
  if (entry.diffTooLarge !== undefined) {
    return `⚠️ 差分画像が大きすぎて（${megabytes(entry.diffTooLarge)} MB）添付できません`
  }

  return entry.kind === 'modified' ? '（差分画像なし）' : '（なし）'
}

const fileLine = (entry: ReportEntry): string => {
  const slash = entry.path.lastIndexOf('/')
  const directory = escapeHtml(entry.path.slice(0, slash))
  const name = escapeHtml(entry.path.slice(slash + 1))

  return `<b>${KIND_LABEL[entry.kind]}</b> <code>${name}</code><br><sub>${directory}</sub>`
}

/**
 * 変更ごとに「ファイル名の行」と「before | after | diff」の表を1つずつ、行ごとの配列で返す。
 * ファイル名を表の列にしないのは、画像の幅を広く取るため。
 * `srcFor` で画像のURL（コメントなら絶対URL、レポートなら相対パス）を切り替える。
 */
export const buildTable = (entries: ReportEntry[], srcFor: (entry: ReportEntry, side: Side) => string): string[] => {
  const imageCell = (entry: ReportEntry, side: Side): string =>
    hasImage(entry, side) ? `<img src="${srcFor(entry, side)}" width="${entry.widths[side] ?? MAX_DISPLAY_WIDTH}" alt="${side}">` : emptyCell(entry, side)
  const block = (entry: ReportEntry): string[] => [
    fileLine(entry),
    '',
    '| before | after | diff |',
    '| --- | --- | --- |',
    `| ${imageCell(entry, 'before')} | ${imageCell(entry, 'after')} | ${imageCell(entry, 'diff')} |`,
    '',
  ]

  return entries.flatMap(block)
}

/** レポート1ページあたりの件数（GitHubのMarkdown描画の負荷を抑えるため分割する） */
export const REPORT_PAGE_SIZE = 50

export const reportPageCount = (total: number): number => Math.ceil(total / REPORT_PAGE_SIZE)

/** ページ `page`（1始まり）に含まれる件数の範囲（1始まり、両端を含む） */
export const pageRange = (total: number, page: number): { from: number; to: number } => ({
  from: (page - 1) * REPORT_PAGE_SIZE + 1,
  to: Math.min(page * REPORT_PAGE_SIZE, total),
})

/** レポートの1ページ（Markdown）。before/after はコミット固定のURL、diff は添付画像のURLで参照する */
export const buildReportPage = (entries: ReportEntry[], page: number, sources: RevisionSources, diffUrl: (path: string) => string): string => {
  const total = entries.length
  const pageCount = reportPageCount(total)
  const counts = summarize(entries)
  const { from, to } = pageRange(total, page)

  return [
    `# UIの変更（VRTスナップショット） ${page} / ${pageCount}`,
    '',
    `コミット ${sources.headSha.slice(0, 12)} 時点。全 ${total} 件（追加 ${counts.added} / 変更 ${counts.modified} / 削除 ${counts.deleted}）のうち、${from}〜${to} 件目です。`,
    '',
    ...buildTable(entries.slice(from - 1, to), (entry, side) => (side === 'diff' ? diffUrl(entry.path) : revisionImageUrl(sources, side, entry.path))),
    '',
  ].join('\n')
}
