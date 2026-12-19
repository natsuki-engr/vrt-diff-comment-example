export type Side = 'before' | 'after' | 'diff'

/** PRコメント・レポートに埋め込むリポジトリ内の画像URL。コミットSHA固定なので、後続のpushでも壊れない */
export const imageUrl = (repository: string, commitSha: string, path: string): string => {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/')

  return `https://github.com/${repository}/blob/${commitSha}/${encodedPath}?raw=true`
}

/** before/after の画像は、リポジトリのコミットにすでにあるファイルを直接参照する */
export type RevisionSources = {
  repository: string
  /** base とのマージベースのコミットSHA（before の画像） */
  baseSha: string
  /** PRのHEADのSHA（after の画像、コメントの「何時点か」） */
  headSha: string
}

export const revisionImageUrl = ({ repository, baseSha, headSha }: RevisionSources, side: 'before' | 'after', path: string): string => imageUrl(repository, side === 'before' ? baseSha : headSha, path)

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const IHDR_WIDTH_OFFSET = 16
const IHDR_END = 24

/** コメント内で画像1枚に使う最大の表示幅（before/after/diff を横に並べても収まる幅） */
export const MAX_DISPLAY_WIDTH = 240

/** PNGのヘッダー（IHDR）から画像の幅（px）を読む。PNGでない・短すぎる場合は null */
export const pngWidth = (bytes: Uint8Array): number | null => {
  if (bytes.length < IHDR_END || !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    return null
  }

  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(IHDR_WIDTH_OFFSET)
}

/**
 * 画像ごとの原寸の幅（PNGでなければ null）から、コメント内の表示幅を決める。
 * 最大幅を超える画像がある場合は、全画像に共通の縮小率をかける（拡大はしない）。
 * 画像ごとに上限をかけると、サイズが違う画像が同じ幅に揃ってしまい、変更前後の大きさの違いが見えなくなるため。
 */
export const displayWidths = (naturals: Partial<Record<Side, number | null>>): Partial<Record<Side, number>> => {
  const known = Object.values(naturals).filter((width): width is number => typeof width === 'number')
  const scale = Math.min(1, MAX_DISPLAY_WIDTH / Math.max(...known, 1))

  return Object.fromEntries(Object.entries(naturals).map(([side, width]) => [side, typeof width === 'number' ? Math.max(1, Math.round(width * scale)) : MAX_DISPLAY_WIDTH]))
}
