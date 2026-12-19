import type { ApiResponse, GitHubApi } from './github-api.ts'

const DEFAULT_WAIT_MS = 60_000
const MAX_WAIT_MS = 120_000
const MAX_ATTEMPTS = 3

const isRateLimited = (response: ApiResponse): boolean => {
  if (response.status === 429) {
    return true
  }
  if (response.status !== 403) {
    return false
  }
  const message = (response.data as { message?: unknown } | null)?.message
  const headers = response.headers ?? {}

  return 'retry-after' in headers || headers['x-ratelimit-remaining'] === '0' || (typeof message === 'string' && /rate limit/i.test(message))
}

/**
 * レート制限（403 / 429）の応答を受けたとき、GitHubのドキュメントに沿って待つ時間（ms）を返す。
 * 1. retry-after があればその秒数、2. x-ratelimit-remaining が 0 なら x-ratelimit-reset の時刻まで、
 * 3. どちらもなければ1分から始めて、制限が続く（attempt が増える）たびに2倍にする（指数バックオフ）。
 * レート制限でなければ null。
 */
export const rateLimitWaitMs = (response: ApiResponse, now: number, attempt = 1): number | null => {
  if (!isRateLimited(response)) {
    return null
  }
  const headers = response.headers ?? {}
  if (headers['retry-after']) {
    return Number(headers['retry-after']) * 1000
  }
  if (headers['x-ratelimit-remaining'] === '0' && headers['x-ratelimit-reset']) {
    return Math.max(Number(headers['x-ratelimit-reset']) * 1000 - now, 1000)
  }

  return DEFAULT_WAIT_MS * 2 ** (attempt - 1)
}

type Options = {
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  maxAttempts?: number
}

/**
 * レート制限の応答は、指定された時間だけ待って再送する。
 * 待ち時間が長すぎる（2分超）場合や、上限回数に達した場合は、最後の応答をそのまま返す（呼び出し側がエラーにする）。
 */
export const withRateLimitRetry = (api: GitHubApi, { sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), now = Date.now, maxAttempts = MAX_ATTEMPTS }: Options = {}): GitHubApi => ({
  request: async (method, path, body) => {
    for (let attempt = 1; ; attempt += 1) {
      const response = await api.request(method, path, body)
      const waitMs = rateLimitWaitMs(response, now(), attempt)
      if (waitMs === null || waitMs > MAX_WAIT_MS || attempt >= maxAttempts) {
        return response
      }
      console.warn(`GitHub API がレート制限を返しました（${method} ${path}）。${Math.ceil(waitMs / 1000)} 秒待って再試行します（${attempt}/${maxAttempts - 1}）`)
      await sleep(waitMs)
    }
  },
})
