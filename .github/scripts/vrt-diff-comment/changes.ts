export type ChangeKind = 'added' | 'modified' | 'deleted'

export type ChangedImage = {
  path: string
  kind: ChangeKind
}

const SNAPSHOT_PATH_PATTERNS = [
  // Vitest Browser Mode: resources/**/__screenshots__/**/*.png
  /^resources\/(?:.+\/)?__screenshots__\/.+\.png$/,
  // Playwright: playwright/**/*-snapshots/*.png
  /^playwright\/(?:.+\/)?[^/]+-snapshots\/[^/]+\.png$/,
]

const KIND_BY_STATUS: Record<string, ChangeKind> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
}

export const isSnapshotImage = (path: string): boolean => SNAPSHOT_PATH_PATTERNS.some(pattern => pattern.test(path))

/**
 * `git diff --name-status -z --no-renames` の出力（`<status>\0<path>\0` の繰り返し）を、
 * スナップショット画像の変更一覧に変換する。-z なので日本語などのパスもクォートされない。
 */
export const parseNameStatus = (output: string): ChangedImage[] => {
  const fields = output.split('\0')
  const changes: ChangedImage[] = []

  for (let i = 0; i + 1 < fields.length; i += 2) {
    const kind = KIND_BY_STATUS[fields[i]]
    const path = fields[i + 1]
    if (kind && isSnapshotImage(path)) {
      changes.push({ path, kind })
    }
  }

  return changes.toSorted((a, b) => a.path.localeCompare(b.path))
}

export const summarize = (changes: ChangedImage[]): Record<ChangeKind, number> => ({
  added: changes.filter(change => change.kind === 'added').length,
  modified: changes.filter(change => change.kind === 'modified').length,
  deleted: changes.filter(change => change.kind === 'deleted').length,
})

/** 差分画像（reg-cli）が必要か。比べる相手がある変更（modified）があるときだけ必要 */
export const needsDiff = (changes: ChangedImage[]): boolean => changes.some(change => change.kind === 'modified')
