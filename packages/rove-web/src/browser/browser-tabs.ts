import { moveTo } from "../lib/slide-order.ts"
import { docOf, filePath, isLoopbackHost, isWebPage, sourceOf } from "./browser-url.ts"
import type { FileJump } from "./file-jump.ts"

export interface BrowserTab {
  readonly id: string
  readonly urls: readonly string[]
  readonly at: number
  readonly read?: number
  readonly jump?: FileJump & { readonly url: string }
}

export interface BrowserColumn {
  readonly kind: "browser"
  readonly tabs: readonly BrowserTab[]
  readonly active: string
  readonly recent: readonly string[]
  readonly next: number
  readonly front?: readonly string[]
}

export const MAX_TABS = 12
export const MAX_FRAMES = 5
export const BROWSER_HISTORY = 30

export function browserUrl(tab: BrowserTab): string {
  return tab.urls[tab.at] ?? ""
}

const namedFile = (url: string): string | null => filePath(url) ?? sourceOf(url) ?? docOf(url)

export function browserHost(url: string): string {
  const path = namedFile(url)
  if (path !== null) return path.slice(path.lastIndexOf("/") + 1)
  try {
    return new URL(url).host.replace(/^www\./, "")
  } catch {
    return url
  }
}

export function browserOrigin(url: string): string | null {
  if (!url || filePath(url) !== null) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.origin : null
  } catch {
    return null
  }
}

function shortPathOf(pathname: string): string {
  const clean = pathname.replace(/\/+$/, "")
  if (!clean || clean === "/") return ""
  if (clean.length <= 22) return clean
  const last = clean.slice(clean.lastIndexOf("/") + 1)
  return last ? `/…/${last}` : clean.slice(0, 22)
}

export function browserTabLabel(url: string, title?: string, duplicateHost = false): string {
  if (!url) return ""
  const path = namedFile(url)
  if (path !== null) return path.slice(path.lastIndexOf("/") + 1)
  const cleanTitle = title?.trim()
  if (cleanTitle) return cleanTitle
  try {
    const parsed = new URL(url)
    const host = parsed.host.replace(/^www\./, "")
    const shortPath = shortPathOf(parsed.pathname)
    if (isLoopbackHost(parsed.hostname)) {
      if (shortPath && parsed.port) return `:${parsed.port}${shortPath}`
      if (shortPath) return `${host}${shortPath}`
      return host
    }
    return duplicateHost && shortPath ? `${host}${shortPath}` : host
  } catch {
    return url
  }
}

export function blankBrowser(first = 1): BrowserColumn {
  const id = `t${first}`
  return { kind: "browser", tabs: [{ id, urls: [], at: -1 }], active: id, recent: [id], next: first + 1 }
}

export function activateTab(col: BrowserColumn, id: string): BrowserColumn {
  if (!col.tabs.some((tab) => tab.id === id)) return col
  if (col.active === id && col.recent.at(-1) === id) return col
  return { ...col, active: id, recent: [...col.recent.filter((r) => r !== id), id] }
}

function trim(col: BrowserColumn): BrowserColumn {
  if (col.tabs.length <= MAX_TABS) return col
  const victim = col.tabs
    .filter((tab) => tab.id !== col.active && !col.front?.includes(tab.id))
    .sort((a, b) => col.recent.indexOf(a.id) - col.recent.indexOf(b.id))[0]
  return (victim && dropTab(col, victim.id)) ?? col
}

function addTab(col: BrowserColumn, urls: readonly string[]): BrowserColumn {
  const id = `t${col.next}`
  const tab: BrowserTab = { id, urls, at: urls.length - 1 }
  return trim(activateTab({ ...col, tabs: [...col.tabs, tab], next: col.next + 1 }, id))
}

export function newTab(col: BrowserColumn): BrowserColumn {
  return addTab(col, [])
}

function replaceTab(col: BrowserColumn, tab: BrowserTab): BrowserColumn {
  return { ...col, tabs: col.tabs.map((t) => (t.id === tab.id ? tab : t)) }
}

export function navigate(col: BrowserColumn, id: string, url: string): BrowserColumn {
  const hit = col.tabs.find((tab) => tab.id === id)
  if (!hit || browserUrl(hit) === url) return col
  const urls = [...hit.urls.slice(0, hit.at + 1), url].slice(-BROWSER_HISTORY)
  return replaceTab(col, { ...hit, urls, at: urls.length - 1 })
}

export type FrameMove = "push" | "replace" | "traverse"

export function followFrame(col: BrowserColumn, id: string, from: string, url: string, how: FrameMove): BrowserColumn {
  const hit = col.tabs.find((tab) => tab.id === id)
  if (!hit || browserUrl(hit) !== from) return col
  if (how === "replace")
    return replaceTab(col, { ...hit, urls: hit.urls.map((old, at) => (at === hit.at ? url : old)) })
  const beside = how === "traverse" ? [hit.at - 1, hit.at + 1].find((at) => hit.urls[at] === url) : undefined
  return beside === undefined ? navigate(col, id, url) : stepTab(col, id, beside)
}

export function stepTab(col: BrowserColumn, id: string, at: number): BrowserColumn {
  const hit = col.tabs.find((tab) => tab.id === id)
  if (!hit || at === hit.at || at < 0 || at >= hit.urls.length) return col
  return replaceTab(col, { ...hit, at })
}

export function openUrl(
  col: BrowserColumn,
  url: string,
  opts?: { readonly newTab?: boolean; readonly reuseSameOrigin?: boolean },
): BrowserColumn {
  if (opts?.newTab) return addTab(col, [url])
  const same = col.tabs.find((tab) => browserUrl(tab) === url)
  if (same) return activateTab(col, same.id)
  if (opts?.reuseSameOrigin !== false) {
    const origin = browserOrigin(url)
    if (origin) {
      const active = col.tabs.find((tab) => tab.id === col.active)
      const sameOrigin =
        active && browserOrigin(browserUrl(active)) === origin
          ? active
          : col.tabs.find((tab) => browserOrigin(browserUrl(tab)) === origin)
      if (sameOrigin) return navigate(activateTab(col, sameOrigin.id), sameOrigin.id, url)
    }
  }
  const blank = col.tabs.find((tab) => browserUrl(tab) === "")
  if (blank) return navigate(activateTab(col, blank.id), blank.id, url)
  return addTab(col, [url])
}

export function openBehind(col: BrowserColumn, url: string): BrowserColumn {
  if (col.tabs.some((tab) => browserUrl(tab) === url)) return col
  return activateTab(addTab(col, [url]), col.active)
}

export const jumpInTab = (col: BrowserColumn, url: string, jump: FileJump): BrowserColumn => ({
  ...col,
  tabs: col.tabs.map((tab) => (tab.id === col.active ? { ...tab, jump: { ...jump, url } } : tab)),
})

function givesWay(shown: string, url: string): boolean {
  const page = (one: string) => isWebPage(filePath(one) ?? "")
  const code = (one: string) => sourceOf(one) !== null
  if ((code(shown) && page(url)) || (page(shown) && code(url))) return false
  return shown === "" || code(shown) || filePath(shown) !== null
}

export function openFileTab(col: BrowserColumn, url: string, read?: number, jump?: FileJump): BrowserColumn {
  const same = col.tabs.find((tab) => browserUrl(tab) === url)
  const shown = col.tabs.find((tab) => tab.id === col.active)
  const reuse = shown && givesWay(browserUrl(shown), url)
  const next = same ? activateTab(col, same.id) : reuse ? navigate(col, shown.id, url) : openUrl(col, url)
  const tab = next.tabs.find((t) => t.id === next.active)
  if (!tab || ((read === undefined || tab.read === read) && !jump && !tab.jump)) return next
  const { jump: _, ...rest } = tab
  return replaceTab(next, {
    ...rest,
    ...(read === undefined ? {} : { read }),
    ...(jump ? { jump: { ...jump, url } } : {}),
  })
}

export function rereadFileTab(col: BrowserColumn, url: string, read: number): BrowserColumn {
  const tab = col.tabs.find((t) => browserUrl(t) === url)
  return tab ? replaceTab(col, { ...tab, read }) : col
}

function dropTab(col: BrowserColumn, id: string): BrowserColumn | null {
  const tabs = col.tabs.filter((tab) => tab.id !== id)
  if (tabs.length === 0) return null
  const recent = col.recent.filter((r) => r !== id)
  if (col.active !== id) return { ...col, tabs, recent }
  const active = [...recent].reverse().find((r) => tabs.some((tab) => tab.id === r)) ?? (tabs[0] as BrowserTab).id
  return { ...col, tabs, active, recent: [...recent.filter((r) => r !== active), active] }
}

export function closeTab(col: BrowserColumn, id: string): BrowserColumn | null {
  return col.tabs.some((tab) => tab.id === id) ? dropTab(col, id) : col
}

export function closeUrlTab(col: BrowserColumn, url: string): BrowserColumn | null {
  const tab = col.tabs.find((row) => browserUrl(row) === url)
  return tab ? dropTab(col, tab.id) : col
}

export function swapTabUrl(col: BrowserColumn, id: string, url: string): BrowserColumn {
  const tab = col.tabs.find((one) => one.id === id)
  return tab ? replaceTab(col, { ...tab, urls: tab.urls.map((old, at) => (at === tab.at ? url : old)) }) : col
}

export function renameUrlTab(col: BrowserColumn, from: string, to: string): BrowserColumn {
  if (!col.tabs.some((tab) => tab.urls.includes(from))) return col
  const rename = (tab: BrowserTab) => ({ ...tab, urls: tab.urls.map((url) => (url === from ? to : url)) })
  return { ...col, tabs: col.tabs.map(rename) }
}

export function closeOtherTabs(col: BrowserColumn, id: string): BrowserColumn {
  const keep = col.tabs.find((tab) => tab.id === id)
  if (!keep) return col
  return { ...col, tabs: [keep], active: id, recent: [id] }
}

export function moveTab(col: BrowserColumn, id: string, to: number): BrowserColumn {
  const tab = col.tabs.find((row) => row.id === id)
  if (!tab || !col.tabs[to] || col.tabs[to] === tab) return col
  return { ...col, tabs: moveTo(col.tabs, tab, to) }
}

export const tabsInStableFrameOrder = (tabs: readonly BrowserTab[]): BrowserTab[] =>
  [...tabs].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))

export function mountedTabs(prev: readonly string[], active: string, tabs: readonly BrowserTab[]): string[] {
  const live = new Set(tabs.map((tab) => tab.id))
  const next = [...prev.filter((id) => live.has(id) && id !== active), ...(live.has(active) ? [active] : [])]
  return next.slice(Math.max(0, next.length - MAX_FRAMES))
}

export function parseBrowser(rawTabs: unknown, active: unknown, recent: unknown, next: unknown): BrowserColumn | null {
  if (!Array.isArray(rawTabs)) return null
  const tabs: BrowserTab[] = []
  for (const raw of rawTabs) {
    if (!raw || typeof raw !== "object") continue
    const r = raw as Record<string, unknown>
    if (typeof r.id !== "string" || !/^t\d+$/.test(r.id) || tabs.some((tab) => tab.id === r.id)) continue
    const urls = Array.isArray(r.urls)
      ? r.urls.filter((u): u is string => typeof u === "string" && u !== "").slice(-BROWSER_HISTORY)
      : []
    const at = typeof r.at === "number" && Number.isInteger(r.at) ? r.at : urls.length - 1
    tabs.push({ id: r.id, urls, at: urls.length === 0 ? -1 : Math.min(urls.length - 1, Math.max(0, at)) })
  }
  const first = tabs[0]
  if (!first) return null
  const ids = new Set(tabs.map((tab) => tab.id))
  const seen = Array.isArray(recent) ? recent.filter((id): id is string => typeof id === "string" && ids.has(id)) : []
  const shown = typeof active === "string" && ids.has(active) ? active : (seen.at(-1) ?? first.id)
  const highest = Math.max(...tabs.map((tab) => Number(tab.id.slice(1))))
  return {
    kind: "browser",
    tabs,
    active: shown,
    recent: [...seen.filter((id) => id !== shown), shown],
    next: Math.max(highest + 1, typeof next === "number" && Number.isInteger(next) ? next : 0),
  }
}
