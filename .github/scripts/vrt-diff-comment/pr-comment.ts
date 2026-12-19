import { COMMENT_MARKER } from './comment-body.ts'
import { requestOk, type GitHubApi } from './github-api.ts'

type IssueComment = { id: number; body?: string | null }

const PER_PAGE = 100

export const findMarkerComment = async (api: GitHubApi, pullNumber: number): Promise<IssueComment | undefined> => {
  for (let page = 1; ; page += 1) {
    const comments = (await requestOk(api, 'GET', `/issues/${pullNumber}/comments?per_page=${PER_PAGE}&page=${page}`)) as IssueComment[]
    // マーカーで始まるコメントだけを対象にする（引用などで本文中にマーカーが含まれる場合を除く）
    const found = comments.find(comment => comment.body?.startsWith(COMMENT_MARKER))
    if (found || comments.length < PER_PAGE) {
      return found
    }
  }
}

/** マーカー付きのコメントがあれば本文を上書きし、なければ新規作成する */
export const upsertComment = async (api: GitHubApi, pullNumber: number, body: string): Promise<void> => {
  const existing = await findMarkerComment(api, pullNumber)

  if (existing) {
    await requestOk(api, 'PATCH', `/issues/comments/${existing.id}`, { body })
  } else {
    await requestOk(api, 'POST', `/issues/${pullNumber}/comments`, { body })
  }
}

/** マーカー付きのコメントがある場合だけ本文を上書きする（なければ何もしない） */
export const updateCommentIfExists = async (api: GitHubApi, pullNumber: number, body: string): Promise<void> => {
  const existing = await findMarkerComment(api, pullNumber)
  if (existing) {
    await requestOk(api, 'PATCH', `/issues/comments/${existing.id}`, { body })
  }
}
