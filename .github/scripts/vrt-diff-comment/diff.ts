import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export type DiffInput = {
  path: string
  before: Uint8Array
  after: Uint8Array
}

/** reg-cli を実行して `diffDir` に差分画像を出力する。差分があっても失敗扱いにしない（-I） */
export type RunRegCli = (afterDir: string, beforeDir: string, diffDir: string) => void

const runRegCli: RunRegCli = (afterDir, beforeDir, diffDir) => {
  execFileSync('npx', ['--no-install', 'reg-cli', afterDir, beforeDir, diffDir, '--json', join(dirname(diffDir), 'reg.json'), '--diffFormat', 'png', '--ignoreChange'], {
    stdio: ['ignore', 'ignore', 'inherit'],
  })
}

const write = (dir: string, path: string, content: Uint8Array): void => {
  const destination = join(dir, path)
  mkdirSync(dirname(destination), { recursive: true })
  writeFileSync(destination, content)
}

/**
 * before / after のPNGをreg-cliでピクセル比較し、差分画像（元のパス → PNG）を返す。
 * ピクセルが同一の画像（メタデータだけの違いなど）には差分画像ができないので、結果に含まれない。
 */
export const generateDiffs = (inputs: DiffInput[], run: RunRegCli = runRegCli): Map<string, Uint8Array> => {
  if (inputs.length === 0) {
    return new Map()
  }

  const workDir = mkdtempSync(join(tmpdir(), 'vrt-diff-'))
  try {
    const [afterDir, beforeDir, diffDir] = ['after', 'before', 'diff'].map(name => join(workDir, name))
    mkdirSync(diffDir)
    inputs.forEach(({ path, before, after }) => {
      write(beforeDir, path, before)
      write(afterDir, path, after)
    })

    run(afterDir, beforeDir, diffDir)

    return new Map(inputs.filter(({ path }) => existsSync(join(diffDir, path))).map(({ path }) => [path, readFileSync(join(diffDir, path))]))
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}
