import { fileURLToPath } from "node:url"
import { CURRENT_VERSION } from "@sma1lboy/rove-daemon/version.ts"
import pkg from "@sma1lboy/rove/package.json" with { type: "json" }
import { isDev } from "./env.ts"
import { DEFAULT_RELEASE_CHANNEL, type ReleaseChannel, channelFor } from "./release-channels.ts"
import { type SourceBuild, sourceBuild } from "./source-build.ts"

export { CURRENT_VERSION }

export const PACKAGE_NAME: string = pkg.name

export function repoSlug(): string | null {
  const url = (pkg.repository as { url?: string } | undefined)?.url
  if (!url) return null
  const m = url.match(/github\.com[:/]([^/]+)\/([^/.]+)/)
  if (!m || !m[1] || !m[2]) return null
  return `${m[1]}/${m[2]}`
}

export const UPDATE_SCRIPT_URL = "https://raw.githubusercontent.com/Sma1lboy/rove/main/scripts/update.sh"

export const UPDATE_COMMAND = `curl -fsSL ${UPDATE_SCRIPT_URL} | sh`

export function updateCommandFor(target?: string): string {
  return target === undefined || target === DEFAULT_RELEASE_CHANNEL
    ? UPDATE_COMMAND
    : `${UPDATE_COMMAND} -s -- ${target}`
}

export function owningNpmPrefix(modulePath: string = fileURLToPath(import.meta.url)): string | null {
  const marker = "/lib/node_modules/"
  const at = modulePath.indexOf(marker)
  if (at <= 0) return null
  return modulePath.slice(0, at)
}

export function recommendedGlobalInstallCommand(prefix = owningNpmPrefix()): string {
  const target = `${PACKAGE_NAME}@latest`
  return prefix === null ? `npm install -g ${target}` : `npm install -g --prefix ${prefix} ${target}`
}

export const BREAKING_VERSIONS: readonly string[] = []

export function breakingVersionsCrossed(
  from: string,
  to: string,
  breaking: readonly string[] = BREAKING_VERSIONS,
): string[] {
  const [lo, hi] = compareSemver(from, to) <= 0 ? [from, to] : [to, from]
  return breaking.filter((b) => compareSemver(b, lo) > 0 && compareSemver(b, hi) <= 0)
}

const FETCH_TIMEOUT_MS = 3_000
const PACKUMENT_TIMEOUT_MS = 15_000

export function channelOf(version: string = CURRENT_VERSION): ReleaseChannel {
  return channelFor(version)
}

export type UpdateInfo = {
  current: string
  latest: string
  hasUpdate: boolean
  channel: ReleaseChannel
  source?: SourceBuild
}

async function fetchLatestFromRegistry(packageName: string, channel: ReleaseChannel): Promise<string | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS)
  try {
    const encoded = packageName.replace("/", "%2F")
    const res = await fetch(`https://registry.npmjs.org/${encoded}/${channel}`, {
      signal: ctrl.signal,
      headers: { accept: "application/json" },
    })
    if (!res.ok) return null
    const body = (await res.json()) as { version?: unknown }
    if (typeof body.version !== "string") return null
    return body.version
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function fetchPublishedAt(packageName: string, version: string): Promise<number | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), PACKUMENT_TIMEOUT_MS)
  try {
    const encoded = packageName.replace("/", "%2F")
    const res = await fetch(`https://registry.npmjs.org/${encoded}`, {
      signal: ctrl.signal,
      headers: { accept: "application/json" },
    })
    if (!res.ok) return null
    const body = (await res.json()) as { time?: Record<string, unknown> }
    const stamp = body.time?.[version]
    const ms = typeof stamp === "string" ? Date.parse(stamp) : Number.NaN
    return Number.isFinite(ms) ? ms : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export function isNewerSemver(latest: string, current: string): boolean {
  const core = compareSemver(latest, current)
  if (core !== 0) return core > 0
  return comparePrerelease(prereleaseOf(latest), prereleaseOf(current)) > 0
}

function prereleaseOf(version: string): string | undefined {
  const dash = version.indexOf("-")
  return dash === -1 ? undefined : version.slice(dash + 1) || undefined
}

function comparePrerelease(a: string | undefined, b: string | undefined): number {
  if (a === b) return 0
  if (a === undefined) return 1
  if (b === undefined) return -1
  const aParts = a.split(".")
  const bParts = b.split(".")
  for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
    const av = aParts[i]
    const bv = bParts[i]
    if (av === undefined) return -1
    if (bv === undefined) return 1
    if (av === bv) continue
    const an = /^\d+$/.test(av) ? Number.parseInt(av, 10) : null
    const bn = /^\d+$/.test(bv) ? Number.parseInt(bv, 10) : null
    if (an !== null && bn !== null) return an > bn ? 1 : -1
    if (an !== null) return -1
    if (bn !== null) return 1
    return av > bv ? 1 : -1
  }
  return 0
}

export function compareSemver(aVersion: string, bVersion: string): number {
  const norm = (v: string) => v.split("-")[0] ?? v
  const a = norm(aVersion)
    .split(".")
    .map((s) => Number.parseInt(s, 10))
  const b = norm(bVersion)
    .split(".")
    .map((s) => Number.parseInt(s, 10))
  for (let i = 0; i < 3; i++) {
    const av = a[i] ?? 0
    const bv = b[i] ?? 0
    if (Number.isNaN(av) || Number.isNaN(bv)) return 0
    if (av > bv) return 1
    if (av < bv) return -1
  }
  return 0
}

export async function checkLatestVersion(
  opts: { force?: boolean; channel?: ReleaseChannel; minAgeHours?: number; now?: () => number } = {},
): Promise<UpdateInfo | null> {
  const channel = opts.channel ?? channelOf()
  const fake = process.env.ROVE_FAKE_UPDATE
  if (fake) {
    return { current: CURRENT_VERSION, latest: fake, hasUpdate: isNewerSemver(fake, CURRENT_VERSION), channel }
  }

  if (isDev() && !opts.force) return null

  const latest = await fetchLatestFromRegistry(PACKAGE_NAME, channel)
  if (!latest) return null
  const source = sourceBuild()
  if (source) return { current: CURRENT_VERSION, latest, hasUpdate: false, channel, source }
  let hasUpdate = isNewerSemver(latest, CURRENT_VERSION)
  const minAgeMs = (opts.minAgeHours ?? 0) * 3_600_000
  if (hasUpdate && minAgeMs > 0) {
    const publishedAt = await fetchPublishedAt(PACKAGE_NAME, latest)
    const now = (opts.now ?? Date.now)()
    if (publishedAt !== null && now - publishedAt < minAgeMs) hasUpdate = false
  }
  return { current: CURRENT_VERSION, latest, hasUpdate, channel }
}

export type ReleaseNotes = {
  body: string
  url: string
  version: string
}

export type ReleaseNotesRangeItem = ReleaseNotes

export type ReleaseSummary = {
  version: string
  url: string
}

function versionFromTagName(tagName: unknown, channel?: ReleaseChannel): string | null {
  if (typeof tagName !== "string") return null
  const match = tagName.match(/^v\d+\.\d+\.\d+(?:-([a-z]+)\.\d+)?$/)
  if (!match || (match[1] && match[1] !== channel)) return null
  return tagName.slice(1)
}

export type NotesLocale = "en" | "zh"

export const ZH_NOTES_ASSET = "release-notes.zh.md"

type ReleaseJson = { tag_name?: unknown; html_url?: unknown; body?: unknown; assets?: unknown }

async function notesBody(release: ReleaseJson & { body: string }, locale: NotesLocale, signal: AbortSignal) {
  if (locale !== "zh" || !Array.isArray(release.assets)) return release.body
  const asset = (release.assets as { name?: unknown; browser_download_url?: unknown }[]).find(
    (a) => a.name === ZH_NOTES_ASSET,
  )
  if (typeof asset?.browser_download_url !== "string") return release.body
  try {
    const res = await fetch(asset.browser_download_url, { signal })
    const text = res.ok ? await res.text() : ""
    return text.trim() ? text : release.body
  } catch {
    return release.body
  }
}

export async function fetchReleaseNotes(version: string, locale: NotesLocale = "en"): Promise<ReleaseNotes | null> {
  const slug = repoSlug()
  if (!slug) return null
  const tag = `v${version}`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(`https://api.github.com/repos/${slug}/releases/tags/${tag}`, {
      signal: ctrl.signal,
      headers: {
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
      },
    })
    if (!res.ok) return null
    const body = (await res.json()) as ReleaseJson
    if (typeof body.body !== "string" || typeof body.html_url !== "string") return null
    return { body: await notesBody({ ...body, body: body.body }, locale, ctrl.signal), url: body.html_url, version }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

const RELEASES_PER_PAGE = 100
const MAX_RELEASE_PAGES = 10

async function walkReleases(visit: (release: ReleaseJson) => boolean): Promise<void> {
  const slug = repoSlug()
  if (!slug) return
  for (let page = 1; page <= MAX_RELEASE_PAGES; page++) {
    let body: unknown
    try {
      const res = await fetch(
        `https://api.github.com/repos/${slug}/releases?per_page=${RELEASES_PER_PAGE}&page=${page}`,
        {
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          headers: {
            accept: "application/vnd.github+json",
            "x-github-api-version": "2022-11-28",
          },
        },
      )
      if (!res.ok) return
      body = await res.json()
    } catch {
      return
    }
    if (!Array.isArray(body)) return
    for (const release of body as ReleaseJson[]) if (!visit(release)) return
    if (body.length < RELEASES_PER_PAGE) return
  }
}

export async function fetchReleaseNotesRange(args: {
  current: string
  latest: string
  locale?: NotesLocale
}): Promise<ReleaseNotesRangeItem[]> {
  const channel = channelFor(args.latest)
  const inRange: { version: string; url: string; release: ReleaseJson & { body: string } }[] = []
  await walkReleases((release) => {
    const version = versionFromTagName(release.tag_name, channel)
    if (!version) return true
    if (!isNewerSemver(version, args.current)) return false
    if (isNewerSemver(version, args.latest)) return true
    if (typeof release.html_url === "string" && typeof release.body === "string") {
      inRange.push({ version, url: release.html_url, release: { ...release, body: release.body } })
    }
    return true
  })
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  return Promise.all(
    inRange.map(async ({ version, url, release }) => ({
      version,
      url,
      body: await notesBody(release, args.locale ?? "en", signal),
    })),
  )
}

export async function fetchReleaseSummaries(limit = 12): Promise<ReleaseSummary[]> {
  const summaries: ReleaseSummary[] = []
  await walkReleases((release) => {
    const version = versionFromTagName(release.tag_name)
    if (version && typeof release.html_url === "string") summaries.push({ version, url: release.html_url })
    return summaries.length < limit
  })
  return summaries
}

export function releasePageUrl(version: string): string | null {
  const slug = repoSlug()
  if (!slug) return null
  return `https://github.com/${slug}/releases/tag/v${version}`
}
