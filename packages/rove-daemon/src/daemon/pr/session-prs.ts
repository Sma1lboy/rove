import type { DaemonTask, TaskPRStatus } from "../contracts/contracts.ts"

export const SESSION_PR_CAP = 20

const PR_LINK = /https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/gi
const GITHUB_PR_URL = new RegExp(`^${PR_LINK.source}(?:[/?#].*)?$`, "i")

export interface SessionPr {
  readonly url?: string
  readonly status?: TaskPRStatus
}

const urlOf = ([, owner, repo, number]: RegExpMatchArray): string =>
  `https://github.com/${owner}/${repo}/pull/${Number(number)}`

export function canonicalPrUrl(input: string): string | undefined {
  const m = GITHUB_PR_URL.exec(input.trim())
  return m ? urlOf(m) : undefined
}

export const prUrlsIn = (text: string): string[] => [...text.matchAll(PR_LINK)].map(urlOf)

export function prsOfTask(task: Pick<DaemonTask, "prStatus" | "extraRepos" | "sessionPrs">): SessionPr[] {
  const byUrl = new Map<string, SessionPr>()
  for (const status of [task.prStatus, ...(task.extraRepos ?? []).map((repo) => repo.prStatus)])
    if (status) byUrl.set((status.url ?? `#${status.number}`).toLowerCase(), { url: status.url, status })
  for (const { url, status } of task.sessionPrs ?? [])
    if (!byUrl.has(url.toLowerCase())) byUrl.set(url.toLowerCase(), { url, status })
  return [...byUrl.values()]
}
