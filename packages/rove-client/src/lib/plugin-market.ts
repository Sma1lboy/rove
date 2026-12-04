const SEARCH_TIMEOUT_MS = 5_000

const FIRST_PARTY: readonly { ref: string; desc: string }[] = [
  { ref: "Sma1lboy/rove-plugins/notify", desc: "Desktop/ntfy notifications when an agent finishes or needs input" },
  { ref: "Sma1lboy/rove-plugins/github-start", desc: "Start a Rove task from a GitHub issue or PR" },
  { ref: "Sma1lboy/rove-plugins/worktree-include", desc: "Copy .worktreeinclude-matched files into new worktrees" },
  { ref: "Sma1lboy/rove-plugins/linear-start", desc: "Pick a Linear issue (fzf) and start a task on its branch" },
  { ref: "Sma1lboy/rove-plugins/lazygit", desc: "lazygit on the task worktree, as a pane tab" },
  { ref: "Sma1lboy/rove-plugins/browser", desc: "Chromium rendered as terminal cells (carbonyl) in a pane tab" },
  {
    ref: "Sma1lboy/rove-plugins/github-flow",
    desc: "A board of a repo's open issues and PRs, with the session on each",
  },
]

export interface MarketEntry {
  readonly ref: string
  readonly desc: string
  readonly stars?: number
  readonly firstParty?: boolean
}

export interface MarketplaceResult {
  readonly entries: readonly MarketEntry[]
  readonly offline: boolean
}

async function fetchTopic(topic: string, query: string | undefined): Promise<MarketEntry[] | null> {
  const q = encodeURIComponent(`topic:${topic}${query ? ` ${query}` : ""}`)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), SEARCH_TIMEOUT_MS)
  try {
    const res = await fetch(`https://api.github.com/search/repositories?q=${q}&sort=stars&order=desc&per_page=50`, {
      signal: ctrl.signal,
      headers: { accept: "application/vnd.github+json" },
    })
    if (!res.ok) return null
    const body = (await res.json()) as {
      items?: { full_name?: string; description?: string; stargazers_count?: number }[]
    }
    if (!Array.isArray(body.items)) return null
    return body.items
      .filter((r) => typeof r.full_name === "string")
      .map((r) => ({ ref: r.full_name as string, desc: r.description ?? "", stars: r.stargazers_count }))
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchMarketplace(query?: string): Promise<MarketplaceResult> {
  const topicResults = await Promise.all([fetchTopic("rove-plugin", query)])
  const lower = query?.toLowerCase()
  const seeds = FIRST_PARTY.filter((s) => !lower || `${s.ref} ${s.desc}`.toLowerCase().includes(lower)).map((s) => ({
    ...s,
    firstParty: true,
  }))
  return {
    entries: dedupeEntries([...seeds, ...topicResults.flatMap((result) => result ?? []).filter(isOnePlugin)]),
    offline: topicResults.every((result) => result === null),
  }
}

function isOnePlugin(entry: MarketEntry): boolean {
  const folder = `${entry.ref.toLowerCase()}/`
  return !FIRST_PARTY.some((seed) => seed.ref.toLowerCase().startsWith(folder))
}

function dedupeEntries(entries: readonly MarketEntry[]): MarketEntry[] {
  const seen = new Set<string>()
  return entries.filter((entry) => {
    const key = entry.ref.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
