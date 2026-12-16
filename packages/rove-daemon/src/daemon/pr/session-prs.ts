export const SESSION_PR_CAP = 20

const GITHUB_PR_URL = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/i

export function canonicalPrUrl(input: string): string | undefined {
  const m = GITHUB_PR_URL.exec(input.trim())
  if (!m) return undefined
  const [, owner, repo, number] = m
  return `https://github.com/${owner}/${repo}/pull/${Number(number)}`
}
