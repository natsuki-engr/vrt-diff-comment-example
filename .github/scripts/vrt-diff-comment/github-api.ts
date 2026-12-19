export type ApiResponse = {
  status: number
  data: unknown
  /** レスポンスヘッダー（キーは小文字）。レート制限の待機時間の判定に使う */
  headers?: Record<string, string>
}

export type GitHubApi = {
  request: (method: string, path: string, body?: unknown) => Promise<ApiResponse>
}

export const createGitHubApi = (token: string, repository: string, fetchImpl: typeof fetch = fetch): GitHubApi => ({
  request: async (method, path, body) => {
    const response = await fetchImpl(`https://api.github.com/repos/${repository}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()

    return { status: response.status, data: text === '' ? null : JSON.parse(text), headers: Object.fromEntries(response.headers) }
  },
})

export const requestOk = async (api: GitHubApi, method: string, path: string, body?: unknown): Promise<unknown> => {
  const response = await api.request(method, path, body)
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`GitHub API ${method} ${path} failed: ${response.status} ${JSON.stringify(response.data)}`)
  }

  return response.data
}
