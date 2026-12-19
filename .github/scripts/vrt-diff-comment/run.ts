import { appendFileSync } from 'node:fs'
import { needsDiff } from './changes.ts'
import { generateDiffs } from './diff.ts'
import { createGitHubApi } from './github-api.ts'
import { withRateLimitRetry } from './rate-limit.ts'
import { detectChanges, mergeBase, readAt } from './git.ts'
import { createGhArtifactClient } from './artifacts.ts'
import { syncPullRequest } from './sync.ts'

// 使い方: node .github/scripts/vrt-diff-comment/run.ts <needs-diff|sync>
//   needs-diff: 差分画像（reg-cli）が必要か判定して、GITHUB_OUTPUT に needs_diff=true|false を書く（依存のインストール前に動く）。環境変数: BASE_REF
//   sync の環境変数: GITHUB_TOKEN（`gh` にも使う）, GITHUB_REPOSITORY, PR_NUMBER, BASE_REF（例: origin/production）, HEAD_SHA（PRのHEADのSHA）
//   sync は `gh pr-artifact`（gh の拡張）を使うので、事前に `gh extension install github/gh-pr-artifact` が必要
const requireEnv = (name: string): string => {
  const value = process.env[name]
  if (!value) {
    console.error(`環境変数 ${name} が必要です`)
    process.exit(1)
  }

  return value
}

const mode = process.argv[2]

if (mode === 'needs-diff') {
  const result = needsDiff(detectChanges(requireEnv('BASE_REF')))
  console.log(`needs-diff: ${result}`)
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `needs_diff=${result}\n`)
  }
  process.exit(0)
}

const repository = requireEnv('GITHUB_REPOSITORY')
const pullNumber = Number(requireEnv('PR_NUMBER'))
const api = withRateLimitRetry(createGitHubApi(requireEnv('GITHUB_TOKEN'), repository))

if (mode === 'sync') {
  const baseRef = requireEnv('BASE_REF')
  const base = mergeBase(baseRef)
  const result = await syncPullRequest({
    api,
    artifacts: createGhArtifactClient(repository, pullNumber, requireEnv('HEAD_SHA')),
    repository,
    pullNumber,
    headSha: requireEnv('HEAD_SHA'),
    baseSha: base,
    baseBranch: baseRef.replace(/^origin\//, ''),
    changes: detectChanges(baseRef),
    readBefore: path => readAt(base, path),
    readAfter: path => readAt('HEAD', path),
    generateDiffs,
  })
  console.log(`sync: ${result}`)
} else {
  console.error('usage: node run.ts <needs-diff|sync>')
  process.exit(1)
}
