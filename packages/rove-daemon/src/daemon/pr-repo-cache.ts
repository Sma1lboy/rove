import type { GhPrView } from "./pr-status-collector.ts"

export const PR_CACHE_MAX = 512
export const OPEN_LIST_FRESH_MS = 10_000
export const PR_DETAIL_MAX_AGE_MS = 5 * 60_000

export class Lru<K, V> {
  private readonly map = new Map<K, V>()
  constructor(private readonly max: number) {}
  get(key: K): V | undefined {
    const value = this.map.get(key)
    if (value === undefined) return undefined
    this.map.delete(key)
    this.map.set(key, value)
    return value
  }
  set(key: K, value: V): void {
    this.map.delete(key)
    this.map.set(key, value)
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value as K)
  }
  delete(key: K): void {
    this.map.delete(key)
  }
  get size(): number {
    return this.map.size
  }
}

export interface OpenPr {
  readonly url: string
  readonly headRef: string
  readonly headSha: string
  readonly updatedAt: string
}

export interface OpenListEntry {
  readonly etag: string | undefined
  readonly prs: readonly OpenPr[]
  readonly fetchedAt: number
}

export interface PrDetailEntry {
  readonly headSha: string
  readonly updatedAt: string
  readonly view: GhPrView
  readonly fetchedAt: number
}

// Mirrors gh's base-remote pick: `gh repo set-default` (gh-resolved), then upstream > github > origin.
export function githubRepoFromRemotes(gitConfig: string): string | undefined {
  const urls = new Map<string, string>()
  let resolved: string | undefined
  for (const line of gitConfig.split("\n")) {
    const m = /^remote\.(.+)\.(url|gh-resolved) (.+)$/.exec(line.trim())
    if (!m?.[1] || !m[3]) continue
    if (m[2] === "url") urls.set(m[1], m[3])
    else if (m[3] === "base" || m[3].includes("/")) resolved = m[1]
  }
  const name =
    (resolved && urls.has(resolved) ? resolved : undefined) ??
    ["upstream", "github", "origin"].find((n) => urls.has(n)) ??
    urls.keys().next().value
  return name ? githubSlug(urls.get(name) ?? "") : undefined
}

function githubSlug(url: string): string | undefined {
  const m =
    /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|[^@/:]+@)github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(
      url.trim(),
    )
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : undefined
}

export type ApiResponse = { status: 304 } | { status: 200; etag: string | undefined; body: unknown }

/** Parses `gh api -i` stdout; undefined for anything but a well-formed 200 or 304. */
export function parseGhApiInclude(stdout: string): ApiResponse | undefined {
  const sep = /\r?\n\r?\n/.exec(stdout)
  const head = sep ? stdout.slice(0, sep.index) : stdout
  const lines = head.split(/\r?\n/)
  const status = Number(/^HTTP\/\S+ (\d{3})/.exec(lines[0] ?? "")?.[1])
  if (status === 304) return { status: 304 }
  if (status !== 200 || !sep) return undefined
  const etag = lines.find((l) => /^etag:/i.test(l))?.replace(/^etag:\s*/i, "")
  try {
    return { status: 200, etag, body: JSON.parse(stdout.slice(sep.index + sep[0].length)) }
  } catch {
    return undefined
  }
}

export function openPrsFromRest(body: unknown): OpenPr[] | undefined {
  if (!Array.isArray(body)) return undefined
  const out: OpenPr[] = []
  for (const pr of body) {
    const url = pr?.html_url
    const headRef = pr?.head?.ref
    const headSha = pr?.head?.sha
    if (typeof url !== "string" || typeof headRef !== "string" || typeof headSha !== "string") continue
    out.push({ url, headRef, headSha, updatedAt: String(pr.updated_at ?? "") })
  }
  return out
}

/** A cached detail view is reusable only while the PR is unchanged and nothing on it is still settling. */
export function detailReusable(entry: PrDetailEntry | undefined, pr: OpenPr, now: number): boolean {
  if (!entry || entry.headSha !== pr.headSha || entry.updatedAt !== pr.updatedAt) return false
  // ponytail: check runs and reruns don't bump updated_at, so a settled view still refreshes on this age cap.
  if (now - entry.fetchedAt >= PR_DETAIL_MAX_AGE_MS) return false
  if (String(entry.view.mergeable ?? "").toUpperCase() === "UNKNOWN") return false
  const rollup = (entry.view.statusCheckRollup ?? []) as ReadonlyArray<{ status?: string; state?: string }>
  return !rollup.some((c) => {
    const status = (c.status ?? "").toUpperCase()
    const state = (c.state ?? "").toUpperCase()
    return (status !== "" && status !== "COMPLETED") || state === "PENDING" || state === "EXPECTED"
  })
}
