import { type BrowserColumn, type BrowserTab, blankBrowser, openUrl, parseBrowser } from "../browser/browser-tabs.ts"
import type { PanelKind } from "./panel-model.ts"
import {
  type Column,
  type DiffScope,
  PANEL_KINDS,
  type TaskPanel,
  columnOf,
  inKindOrder,
  newPanel,
  showFile,
} from "./panel-model.ts"

export const REMEMBERED_TASKS = 50
export const REMEMBERED_WIDTHS = 500

const KINDS: readonly string[] = ["files", "chat", "diff", "browser", "quota", "bot"] satisfies readonly PanelKind[]

const scopeOf = (raw: unknown): DiffScope => (raw === "branch" || raw === "task" || raw === "turn" ? raw : "working")

function parseColumn(raw: unknown): Column | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (r.kind === "files" || r.kind === "chat" || r.kind === "quota" || r.kind === "bot") return { kind: r.kind }
  if (r.kind === "diff" && typeof r.path === "string" && r.path !== "") {
    return { kind: "diff", path: r.path, scope: scopeOf(r.scope), ...(r.auto === true ? { auto: true } : {}) }
  }
  return r.kind === "browser" ? parseBrowser(r.tabs, r.active, r.recent, r.next) : null
}

function parseWeights(raw: unknown, columns: readonly Column[]): TaskPanel["weights"] {
  if (!raw || typeof raw !== "object") return {}
  const r = raw as Record<string, unknown>
  const entries = columns.flatMap(({ kind }) => {
    const w = r[kind]
    return typeof w === "number" && Number.isFinite(w) && w > 0 ? [[kind, w] as const] : []
  })
  return Object.fromEntries(entries)
}

function oldTabs(r: Record<string, unknown>): { tabs: Record<string, unknown>[]; recent: string[] } | null {
  const groups = [r.top, r.bottom].map((group) =>
    group && typeof group === "object" && "tabs" in group && Array.isArray(group.tabs) ? group.tabs : null,
  )
  if (!groups[0]) return null
  const tabs = groups
    .flatMap((group) => group ?? [])
    .filter((tab): tab is Record<string, unknown> => !!tab && typeof tab === "object" && /^t\d+$/.test(String(tab.id)))
  const recent = Array.isArray(r.recent) ? r.recent.filter((id): id is string => typeof id === "string") : []
  return { tabs, recent }
}

function fromGroups(r: Record<string, unknown>): TaskPanel | null {
  const old = oldTabs(r)
  if (!old) return null
  const kinds = [...new Set(old.tabs.map((tab) => tab.kind))]
  const columns: Column[] = []
  for (const kind of kinds) {
    if (kind === "files" || kind === "chat" || kind === "quota" || kind === "bot") columns.push({ kind })
    if (kind === "diff") {
      const diffs = old.tabs.filter((tab) => tab.kind === "diff" && typeof tab.path === "string" && tab.path !== "")
      const shown = [...old.recent].reverse().map((id) => diffs.find((tab) => tab.id === id))
      const last = shown.find((tab) => tab) ?? diffs[0]
      if (last) columns.push({ kind: "diff", path: last.path as string, scope: scopeOf(last.scope) })
    }
    if (kind === "browser") {
      const browser = parseBrowser(
        old.tabs.filter((tab) => tab.kind === "browser"),
        undefined,
        old.recent,
        r.next,
      )
      if (browser) columns.push(browser)
    }
  }
  return { columns: inKindOrder(columns), weights: {} }
}

export function parsePanel(raw: unknown): TaskPanel | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  if (!Array.isArray(r.columns)) return fromGroups(r)
  const columns: Column[] = []
  for (const entry of r.columns) {
    const col = parseColumn(entry)
    if (col && !columns.some((c) => c.kind === col.kind)) columns.push(col)
  }
  const width = typeof r.width === "number" && Number.isFinite(r.width) && r.width > 0 ? { width: r.width } : {}
  const panel = { columns: inKindOrder(columns), weights: parseWeights(r.weights, columns), ...width }
  const file = r.columns.find((c) => c?.kind === "file" && typeof c.path === "string" && c.path !== "")
  return file ? showFile(panel, file.path) : panel
}

function fromLegacy(view: unknown, url: unknown): TaskPanel {
  const files = newPanel()
  const address = typeof url === "string" && url !== "" ? url : ""
  if (view !== "browser" && !address) return files
  return { ...files, columns: [...files.columns, address ? openUrl(blankBrowser(), address) : blankBrowser()] }
}

function entriesOf(raw: string | null): [string, unknown][] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "{}")
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? Object.entries(parsed) : []
  } catch {
    return []
  }
}

function evict(panels: Readonly<Record<string, TaskPanel>>): Record<string, TaskPanel> {
  const entries = Object.entries(panels)
  const widthOnly = ([, panel]: [string, TaskPanel]) => panel.columns.length === 0 && panel.width !== undefined
  const whole = new Set(
    entries
      .filter((entry) => !widthOnly(entry))
      .slice(-REMEMBERED_TASKS)
      .map(([id]) => id),
  )
  const widths = entries
    .filter(([id, panel]) => !whole.has(id) && panel.width !== undefined)
    .slice(-REMEMBERED_WIDTHS)
    .map(([id, { width }]) => [id, { columns: [], weights: {}, width }] as const)
  return Object.fromEntries([...widths, ...entries.filter(([id]) => whole.has(id))])
}

export function remember(
  panels: Readonly<Record<string, TaskPanel>>,
  taskId: string,
  panel: TaskPanel,
): Record<string, TaskPanel> {
  const next = Object.fromEntries(Object.entries(panels).filter(([id]) => id !== taskId))
  next[taskId] = panel
  return evict(next)
}

export function loadPanels(
  stored: string | null,
  legacy: { tab: string | null; url: string | null },
): Record<string, TaskPanel> {
  const panels: Record<string, TaskPanel> = {}
  for (const [id, raw] of entriesOf(stored)) {
    const panel = parsePanel(raw)
    if (panel) panels[id] = panel
  }
  const views = new Map(entriesOf(legacy.tab).filter(([, v]) => KINDS.includes(v as string)))
  const urls = new Map(entriesOf(legacy.url))
  const old = [...new Set([...views.keys(), ...urls.keys()])].filter((id) => !(id in panels))
  const migrated = Object.fromEntries(old.map((id) => [id, fromLegacy(views.get(id), urls.get(id))]))
  return evict({ ...migrated, ...panels })
}

const KEY = "rove.web.panels"
const STOWED_KEY = "rove.web.stowedPanels"
const LEGACY_VIEW_KEY = "rove.web.panelTab"
const LEGACY_URL_KEY = "rove.web.panelUrl"

const storage = (): Storage | null => (typeof localStorage === "undefined" ? null : localStorage)

export function readPanels(): Record<string, TaskPanel> {
  const store = storage()
  if (!store) return {}
  const legacy = { tab: store.getItem(LEGACY_VIEW_KEY), url: store.getItem(LEGACY_URL_KEY) }
  const panels = loadPanels(store.getItem(KEY), legacy)
  if (legacy.tab !== null || legacy.url !== null) {
    store.setItem(KEY, JSON.stringify(panels))
    store.removeItem(LEGACY_VIEW_KEY)
    store.removeItem(LEGACY_URL_KEY)
  }
  return panels
}

export function withPanel(panels: Record<string, TaskPanel>, taskId: string, raw: unknown): Record<string, TaskPanel> {
  const panel = parsePanel(raw)
  return panel ? remember(panels, taskId, panel) : panels
}

export type StowedKinds = Readonly<Record<string, readonly PanelKind[]>>

export function readStowed(): StowedKinds {
  return Object.fromEntries(
    entriesOf(storage()?.getItem(STOWED_KEY) ?? null).flatMap(([id, raw]) =>
      Array.isArray(raw) ? [[id, raw.filter((kind): kind is PanelKind => KINDS.includes(kind))] as const] : [],
    ),
  )
}

export function saveStowed(stowed: StowedKinds): void {
  const kept = Object.entries(stowed).filter(([, kinds]) => kinds.length > 0)
  if (kept.length > 0) storage()?.setItem(STOWED_KEY, JSON.stringify(Object.fromEntries(kept)))
  else if (storage()?.getItem(STOWED_KEY)) storage()?.removeItem(STOWED_KEY)
}

export const stowAll = (panels: Readonly<Record<string, TaskPanel>>): StowedKinds =>
  Object.fromEntries(Object.entries(panels).map(([id, panel]) => [id, panel.columns.map((col) => col.kind)]))

export interface SavedPanel {
  readonly panel: TaskPanel
  readonly away: readonly PanelKind[]
}

const NOTHING: SavedPanel = { panel: { columns: [], weights: {} }, away: [] }
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

function mergedPages(
  was: BrowserColumn | undefined,
  mine: BrowserColumn | undefined,
  theirs: BrowserColumn | undefined,
): BrowserColumn | undefined {
  const [old, own, other] = [was, mine, theirs].map((col) => new Map(col?.tabs.map((tab) => [tab.id, tab]))) as [
    Map<string, BrowserTab>,
    Map<string, BrowserTab>,
    Map<string, BrowserTab>,
  ]
  const tabs = [
    ...[...own.values()].flatMap((tab) => {
      const before = old.get(tab.id)
      if (!before) return [tab]
      const now = other.get(tab.id)
      return now ? [same(before, tab) ? now : tab] : []
    }),
    ...[...other.values()].filter((tab) => !own.has(tab.id) && !old.has(tab.id)),
  ]
  const [first] = tabs
  if (!first) return undefined
  const open = (id: string | undefined): id is string => tabs.some((tab) => tab.id === id)
  const looked = mine?.recent ?? []
  const elsewhere = theirs?.recent.filter((id) => !own.has(id)) ?? []
  const recent = [...new Set([...looked.slice(0, -1), ...elsewhere, ...looked.slice(-1)])].filter(open)
  const active = [mine && mine.active !== was?.active ? mine.active : theirs?.active, mine?.active, recent.at(-1)].find(
    open,
  )
  return {
    kind: "browser",
    tabs,
    active: active ?? first.id,
    recent,
    next: Math.max(mine?.next ?? 1, theirs?.next ?? 1),
  }
}

export function mergedPanel(was: SavedPanel, mine: SavedPanel, theirs: SavedPanel): SavedPanel {
  const pick = <T>(of: (one: SavedPanel) => T): T => of(same(of(was), of(mine)) ? theirs : mine)
  const pagesOf = ({ panel }: SavedPanel) => panel.columns.find((col): col is BrowserColumn => col.kind === "browser")
  const columns = PANEL_KINDS.flatMap((kind) => {
    const col =
      kind === "browser"
        ? mergedPages(pagesOf(was), pagesOf(mine), pagesOf(theirs))
        : pick(({ panel }) => columnOf(panel, kind))
    return col ? [col] : []
  })
  const width = pick(({ panel }) => panel.width)
  const place = (kind: PanelKind) => (one: SavedPanel) => (columnOf(one.panel, kind) ? one.away.includes(kind) : null)
  return {
    panel: { columns, weights: pick(({ panel }) => panel.weights), ...(width === undefined ? {} : { width }) },
    away: columns.map((col) => col.kind).filter((kind) => pick(place(kind)) ?? place(kind)(theirs)),
  }
}

export function savedPanels(): Map<string, SavedPanel> {
  const stowed = readStowed()
  return new Map(Object.entries(readPanels()).map(([id, panel]) => [id, { panel, away: stowed[id] ?? [] }]))
}

export function savePanels(
  panels: Readonly<Record<string, TaskPanel>>,
  changed: Iterable<string>,
  stowedOf: (taskId: string) => readonly Column[] = () => [],
  known?: Map<string, SavedPanel>,
): void {
  let saved = readPanels()
  const stowed = { ...readStowed() }
  const written = new Map<string, SavedPanel>()
  for (const id of changed) {
    const panel = panels[id] ?? NOTHING.panel
    const stow = stowedOf(id).filter((col) => !panel.columns.some((open) => open.kind === col.kind))
    const mine = {
      panel: { ...panel, columns: inKindOrder([...panel.columns, ...stow]) },
      away: stow.map((col) => col.kind),
    }
    const theirs = known && saved[id]
    const next = theirs ? mergedPanel(known.get(id) ?? NOTHING, mine, { panel: theirs, away: stowed[id] ?? [] }) : mine
    written.set(id, mine)
    saved = remember(saved, id, next.panel)
    stowed[id] = next.away
  }
  storage()?.setItem(KEY, JSON.stringify(saved))
  saveStowed(Object.fromEntries(Object.entries(stowed).filter(([id]) => id in saved)))
  for (const [id, mine] of written) known?.set(id, mine)
}
