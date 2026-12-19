import { execFileSync } from 'node:child_process'
import { parseNameStatus, type ChangedImage } from './changes.ts'

const MAX_BUFFER = 64 * 1024 * 1024

const git = (args: string[]): Buffer => execFileSync('git', args, { maxBuffer: MAX_BUFFER })

/** `<base-ref>...HEAD` の間で変更されたスナップショット画像を返す */
export const detectChanges = (baseRef: string): ChangedImage[] =>
  parseNameStatus(git(['diff', '--name-status', '-z', '--no-renames', `${baseRef}...HEAD`, '--', 'resources', 'playwright']).toString('utf8'))

export const mergeBase = (baseRef: string): string => git(['merge-base', baseRef, 'HEAD']).toString('utf8').trim()

/** `<rev>:<path>` のファイル内容を読む */
export const readAt = (rev: string, path: string): Uint8Array => git(['show', `${rev}:${path}`])
