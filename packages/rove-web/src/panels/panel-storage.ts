import { blankBrowser, openUrl, parseBrowser } from "../browser/browser-tabs.ts"
import type { PanelKind } from "./panel-model.ts"
import { type Column, type DiffScope, type TaskPanel, inKindOrder, newPanel, showFile } from "./panel-model.ts"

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

export function savePanels(panels: Readonly<Record<string, TaskPanel>>, changed: Iterable<string>): void {
  let saved = readPanels()
  for (const id of changed) saved = remember(saved, id, panels[id] ?? { columns: [], weights: {} })
  storage()?.setItem(KEY, JSON.stringify(saved))
}
