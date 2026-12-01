import type {
  SlotCommit,
  SlotDiffStats,
  SlotPrInfo,
  SlotSession,
  SlotSessionState,
  SlotUsageReading,
} from "./slot-data.ts"

export const THEME_SLOTS = [
  "shell.frame",
  "shell.topBar",
  "rail.frame",
  "rail.header",
  "rail.groupHeader",
  "rail.row",
  "rail.footer",
  "session.header",
  "session.body",
  "session.footer",
  "panel.frame",
  "panel.tabs",
  "panel.section",
  "status.bar",
  "package.view",
  "phone.topBar",
  "phone.listHeader",
  "phone.groupHeader",
  "phone.row",
  "phone.sessionHeader",
  "phone.tabs",
] as const

export type ThemeSlotId = (typeof THEME_SLOTS)[number]

export const SLOT_FIELDS: Readonly<Record<ThemeSlotId, readonly string[]>> = {
  "shell.frame": ["taskCount", "selectedTitle", "panelOpen", "railFolded", "filter", "unreadCount"],
  "shell.topBar": ["taskCount", "selectedTitle", "filter", "unreadCount"],
  "rail.header": ["taskCount", "unreadCount", "query"],
  "rail.frame": ["unreadCount", "taskCount", "groupBy", "sortBy"],
  "rail.groupHeader": ["label", "repo", "count", "collapsed", "kind"],
  "rail.row": [
    "title",
    "branch",
    "repo",
    "engine",
    "status",
    "statusLabel",
    "pr",
    "todos",
    "tokens",
    "age",
    "cloud",
    "pinned",
    "diffStats",
    "cost",
  ],
  "rail.footer": ["usageSummary", "settingsLabel", "unreadCount"],
  "session.header": ["title", "branch", "repo", "engine", "status", "tabCount", "activeTab"],
  "session.body": ["title", "branch", "repo", "engine", "status", "tabCount", "activeTab"],
  "session.footer": ["title", "branch", "repo", "engine", "status", "tabCount", "activeTab"],
  "panel.frame": ["title", "branch", "repo", "engine", "status", "activeView"],
  "panel.tabs": ["kind", "title", "hint", "tabCount", "expanded"],
  "panel.section": ["kind", "title", "branch", "repo", "engine", "status", "diffStats", "todos", "pr", "cost"],
  "status.bar": ["connection", "taskTitle", "branch", "engine", "status", "diffStats", "usageSummary"],
  "package.view": ["taskCount", "selectedTitle", "filter", "unreadCount"],
  "phone.topBar": ["taskCount", "selectedTitle", "filter", "unreadCount", "pane", "view"],
  "phone.listHeader": ["taskCount", "selectedTitle", "filter", "unreadCount", "pane", "view"],
  "phone.groupHeader": ["label", "repo", "count", "collapsed", "kind"],
  "phone.row": [
    "title",
    "branch",
    "repo",
    "engine",
    "status",
    "statusLabel",
    "pr",
    "todos",
    "tokens",
    "age",
    "cloud",
    "pinned",
    "diffStats",
    "cost",
  ],
  "phone.sessionHeader": ["taskCount", "selectedTitle", "filter", "unreadCount", "pane", "view"],
  "phone.tabs": ["taskCount", "selectedTitle", "filter", "unreadCount", "pane", "view"],
}

export interface SlotStatusFilter {
  readonly counts: Readonly<Record<string, number>>
  readonly filter: string | null
  readonly onFilter: (bucket: string | null) => void
}

export interface SlotPageLink {
  readonly id: string
  readonly label: string
  readonly active: boolean
  readonly onOpen: () => void
}

export interface SlotShellData extends SlotStatusFilter {
  readonly taskCount: number
  readonly selectedId?: string
  readonly selectedTitle: string
  readonly railFolded: boolean
  readonly onToggleRail: () => void
  readonly mode: "dark" | "light"
  readonly onSetMode: (mode: "dark" | "light") => void
  readonly unreadCount: number
  readonly pages: readonly SlotPageLink[]
  readonly onNewSession: () => void
  readonly onOpenSettings: () => void
  readonly onOpenInbox: () => void
  readonly packageView: string | null
  readonly onPackageView: (view: string | null) => void
}

export interface PackageViewSlotData extends SlotShellData {
  readonly narrow: boolean
  readonly onShowView: (kind: string) => void
}

export interface PhoneBarSlotData extends SlotShellData {
  readonly pane: "list" | "session" | "page" | "view"
  readonly title: string
  readonly onShowList: () => void
  readonly onShowSession: () => void
  readonly views: readonly { readonly kind: string; readonly title: string }[]
  readonly view: string
  readonly onShowView: (kind: string) => void
}

export interface PhoneListHeaderSlotData extends PhoneBarSlotData {
  readonly query: string
  readonly onSearch: (query: string) => void
}

export interface ShellFrameSlotData extends SlotShellData {
  readonly panelOpen: boolean
  readonly narrow: boolean
}

export type ShellTopBarSlotData = SlotShellData

export interface RailFrameSlotData {
  readonly unreadCount: number
  readonly taskCount: number
  readonly groupBy: string
  readonly sortBy: string
  readonly folded: boolean
  readonly narrow: boolean
}

export interface RailHeaderSlotData extends SlotStatusFilter {
  readonly taskCount: number
  readonly unreadCount: number
  readonly narrow: boolean
  readonly query: string
  readonly onSearch: (query: string) => void
  readonly onNewSession: () => void
  readonly onOpenInbox: () => void
  readonly pages: readonly SlotPageLink[]
}

export interface RailGroupHeaderSlotData {
  readonly id: string
  readonly kind: "project" | "state"
  readonly label: string
  readonly repo?: string
  readonly count: number
  readonly collapsed: boolean
  readonly onToggle: () => void
  readonly onNewTask?: () => void
}

export interface RailRowSlotData {
  readonly id: string
  readonly title: string
  readonly branch?: string
  readonly repo?: string
  readonly worktree?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
  readonly engineFamily?: string
  readonly model?: string
  readonly statusKind: string
  readonly statusLabel: string
  readonly state: SlotSessionState
  readonly selected: boolean
  readonly cursor: boolean
  readonly stale: boolean
  readonly pinned: boolean
  readonly depth: number
  readonly pr?: SlotPrInfo
  readonly todos?: { readonly done: number; readonly total: number }
  readonly tokens?: readonly { readonly key: string; readonly text: string }[]
  readonly age?: string
  readonly cloud?: string | null
  readonly diffStats?: SlotDiffStats
  readonly cost?: string
  readonly onSelect: () => void
  readonly onMenu?: (event: unknown) => void
}

export interface RailFooterSlotData {
  readonly unreadCount: number
  readonly settingsLabel: string
  readonly usage: readonly SlotUsageReading[]
  readonly usageSummary: string
  readonly onOpenSettings: () => void
  readonly onOpenInbox: () => void
}

export interface SessionHeaderSlotData {
  readonly taskId: string
  readonly title: string
  readonly branch?: string
  readonly repo?: string
  readonly worktree?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
  readonly engineFamily?: string
  readonly model?: string
  readonly statusKind: string
  readonly state: SlotSessionState
  readonly views: readonly { readonly kind: string; readonly title: string }[]
  readonly tabs: readonly { readonly id: string; readonly label: string; readonly active: boolean }[]
  readonly activeTab?: string
  readonly tabCount: number
  readonly onSelectTab: (tabId: string) => void
  readonly narrow: boolean
  readonly packageView: string | null
  readonly onPackageView: (view: string | null) => void
  readonly view: string
  readonly onShowView: (kind: string) => void
}

export interface SessionBodySlotData extends SessionHeaderSlotData {
  readonly onSend: (text: string) => void
}

export interface SlotPanelView {
  readonly kind: string
  readonly title: string
  readonly open: boolean
}

export interface PanelFrameSlotData {
  readonly taskId: string
  readonly title: string
  readonly branch?: string
  readonly repo?: string
  readonly worktree?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
  readonly engineFamily?: string
  readonly model?: string
  readonly statusKind: string
  readonly diffStats?: SlotDiffStats
  readonly pr?: SlotPrInfo
  readonly views: readonly SlotPanelView[]
  readonly activeView?: string
  readonly onShowView: (kind: string) => void
}

export interface PanelTabsSlotData {
  readonly taskId: string
  readonly kind: string
  readonly title: string
  readonly hint: string
  readonly tabCount: number
  readonly expanded: boolean
  readonly onToggleExpand?: () => void
  readonly onClose: () => void
}

export interface PanelSectionSlotData {
  readonly taskId: string
  readonly index: number
  readonly kind: string
  readonly title: string
  readonly branch?: string
  readonly repo?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
  readonly engineFamily?: string
  readonly model?: string
  readonly statusKind: string
  readonly diffStats?: SlotDiffStats
  readonly todos?: { readonly done: number; readonly total: number }
  readonly pr?: SlotPrInfo
  readonly cost?: string
  readonly commits?: readonly SlotCommit[]
  readonly sessions?: readonly SlotSession[]
}

export interface StatusBarSlotData {
  readonly connection: "open" | "connecting" | "retrying"
  readonly failures: number
  readonly taskTitle?: string
  readonly branch?: string
  readonly engineName?: string
  readonly statusKind?: string
  readonly diffStats?: SlotDiffStats
  readonly usageSummary: string
  readonly onRetry: () => void
}

export interface SlotDataMap {
  readonly "shell.frame": ShellFrameSlotData
  readonly "shell.topBar": ShellTopBarSlotData
  readonly "rail.frame": RailFrameSlotData
  readonly "rail.header": RailHeaderSlotData
  readonly "rail.groupHeader": RailGroupHeaderSlotData
  readonly "rail.row": RailRowSlotData
  readonly "rail.footer": RailFooterSlotData
  readonly "session.header": SessionHeaderSlotData
  readonly "session.body": SessionBodySlotData
  readonly "session.footer": SessionBodySlotData
  readonly "panel.frame": PanelFrameSlotData
  readonly "panel.tabs": PanelTabsSlotData
  readonly "panel.section": PanelSectionSlotData
  readonly "status.bar": StatusBarSlotData
  readonly "package.view": PackageViewSlotData
  readonly "phone.topBar": PhoneBarSlotData
  readonly "phone.listHeader": PhoneListHeaderSlotData
  readonly "phone.groupHeader": RailGroupHeaderSlotData
  readonly "phone.row": RailRowSlotData
  readonly "phone.sessionHeader": PhoneBarSlotData
  readonly "phone.tabs": PhoneBarSlotData
}

const TEMPLATE_RE = /\{\{([a-zA-Z0-9_]+)\}\}/g

export function interpolateSlotTemplate(
  template: string,
  values: Readonly<Record<string, string | number | boolean | null | undefined>>,
): string {
  return template.replace(TEMPLATE_RE, (_match, key: string) => {
    const val = values[key]
    if (val === undefined || val === null || val === false) return ""
    return String(val)
  })
}
