/**
 * The chrome slots a theme package may lay out or replace. Browser-safe: no Node/filesystem imports.
 * rove-web draws them; the TUI reads the same manifest and draws only the palette.
 */

import type {
  SlotCommit,
  SlotDiffStats,
  SlotPrInfo,
  SlotSession,
  SlotSessionState,
  SlotUsageReading,
} from "./slot-data.ts"

/**
 * Canonical chrome slots a theme package may customize.
 * Every slot has a stable id, a closed set of declarative field names, and a
 * typed data contract handed to custom components.
 */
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

/** Declarative field names allowed in `fields`, `secondaryFields`, and `{{field}}` templates per slot. */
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

/** A status filter over the session list: one bucket, or null for all. */
export interface SlotStatusFilter {
  /**
   * Sessions per bucket. Each session is in exactly one state, the one its row's mark reads and its `state` names:
   * `needs` (a prompt, a failure, or a finished turn nobody opened), `working`, `ready` (handed back, or a PR open)
   * and `idle`; the four add up to the list. `attention` (stopped on an error) and `merged` (its PR is merged)
   * count sessions across the states. `waiting-on-you`, `ready-for-review`, `landing` and `unknown` are the
   * daemon's list groups, which read a session another way and agree with no row: for older packages only.
   */
  readonly counts: Readonly<Record<string, number>>
  readonly filter: string | null
  readonly onFilter: (bucket: string | null) => void
}

/** One of the pages the rail links to (Routines, Usage, ...). */
export interface SlotPageLink {
  readonly id: string
  readonly label: string
  readonly active: boolean
  readonly onOpen: () => void
}

/** What the page-level slots share: the session list's filter, the rail's fold, the mode, and the ways out to Rove's own dialogs and pages. */
export interface SlotShellData extends SlotStatusFilter {
  readonly taskCount: number
  readonly selectedId?: string
  readonly selectedTitle: string
  /** A package's top bar stands in for Rove's own fold button, so the fold is here. */
  readonly railFolded: boolean
  readonly onToggleRail: () => void
  readonly mode: "dark" | "light"
  readonly onSetMode: (mode: "dark" | "light") => void
  readonly unreadCount: number
  readonly pages: readonly SlotPageLink[]
  readonly onNewSession: () => void
  readonly onOpenSettings: () => void
  readonly onOpenInbox: () => void
  /**
   * A view of the package's own that it asked Rove to remember (a tab it adds), or null. Rove only keeps the
   * name and hands it to every page-level and session slot: the package decides what each draws for it.
   */
  readonly packageView: string | null
  readonly onPackageView: (view: string | null) => void
}

/**
 * `package.view` is a view of the package's own that needs no session (every session on one timeline, say).
 * While `packageView` names one and the package fills this slot, it takes the centre column, or on a phone the pane.
 */
export interface PackageViewSlotData extends SlotShellData {
  readonly narrow: boolean
  /** Leaves this view for one of Rove's own views of the selected session (`terminal`, `files`, `diff`, ...); nothing with none selected. */
  readonly onShowView: (kind: string) => void
}

/**
 * The phone shows one pane at a time. These move between them, for a package that draws its own bars there
 * (`phone.topBar`, `phone.listHeader`, `phone.sessionHeader`, `phone.tabs`).
 */
export interface PhoneBarSlotData extends SlotShellData {
  /** `list`: the session list. `session`: the open session. `page`: one of Rove's pages or the new-session form. `view`: the package's own `package.view`. */
  readonly pane: "list" | "session" | "page" | "view"
  /** What the pane behind the list shows: the session's title, or the page's name; "" for neither. */
  readonly title: string
  readonly onShowList: () => void
  /** Opens the selected session; does nothing with none selected. */
  readonly onShowSession: () => void
  /** What the open session can show: the terminal, then Rove's own views (Chat, Files, Diff, ...). */
  readonly views: readonly { readonly kind: string; readonly title: string }[]
  /** The one of `views` on screen. */
  readonly view: string
  /** Shows that view of the selected session, and clears `packageView`. */
  readonly onShowView: (kind: string) => void
}

/** `phone.listHeader` also carries the list's search. */
export interface PhoneListHeaderSlotData extends PhoneBarSlotData {
  /** The list's search text; "" when it is not searching. */
  readonly query: string
  readonly onSearch: (query: string) => void
}

/** `shell.frame` wraps the three columns: `defaultNode` is the page. */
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
  /** The list's search text; "" when it is not searching. */
  readonly query: string
  readonly onSearch: (query: string) => void
  readonly onNewSession: () => void
  readonly onOpenInbox: () => void
  /** The pages the rail links to (Routines, Usage, ...): the header stands in for those links too. */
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
  /** The directory the session runs in, by its last segment. */
  readonly worktree?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
  /** The built-in engine it runs (`claude`, `codex`, ...): a preset engine has its own `engineId` but this family. */
  readonly engineFamily?: string
  readonly model?: string
  readonly statusKind: string
  readonly statusLabel: string
  /** The bucket of the status filter the session counts in. */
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
  /** Opens the row's menu; pass it the `contextmenu` event. */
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
  /** The directory the session runs in, by its last segment. */
  readonly worktree?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
  /** The built-in engine it runs (`claude`, `codex`, ...): a preset engine has its own `engineId` but this family. */
  readonly engineFamily?: string
  readonly model?: string
  readonly statusKind: string
  /** The bucket of the status filter the session counts in. */
  readonly state: SlotSessionState
  /** Rove's own views of the session (Files, Diff, Context, ...), titled in the reader's language; `onShowView` opens one. */
  readonly views: readonly { readonly kind: string; readonly title: string }[]
  readonly tabs: readonly { readonly id: string; readonly label: string; readonly active: boolean }[]
  readonly activeTab?: string
  readonly tabCount: number
  readonly onSelectTab: (tabId: string) => void
  /** Phone layout. */
  readonly narrow: boolean
  /** The package's own view, as the page-level slots carry it. */
  readonly packageView: string | null
  readonly onPackageView: (view: string | null) => void
  /** On a phone, the view in the pane (`terminal`, or one of Rove's own such as `files`); `terminal` on a desktop. */
  readonly view: string
  /** Shows one of Rove's own views of this session (`files`, `diff`, `chat`, ...): the side panel's column, or on a phone the pane. */
  readonly onShowView: (kind: string) => void
}

/** `session.body` wraps the terminal (its `defaultNode`); `session.footer` sits under it. */
export interface SessionBodySlotData extends SessionHeaderSlotData {
  /** Types `text` into the session's engine and submits it. */
  readonly onSend: (text: string) => void
}

/** One of Rove's own panel views (Files, Diff, Browser, Context, Chat). */
export interface SlotPanelView {
  readonly kind: string
  readonly title: string
  readonly open: boolean
}

/**
 * `panel.frame` owns the right column: a package draws its own tabs there. `defaultNode` is Rove's columns,
 * for the tabs that show one of `views`.
 */
export interface PanelFrameSlotData {
  readonly taskId: string
  readonly title: string
  readonly branch?: string
  readonly repo?: string
  /** The directory the session runs in, by its last segment. */
  readonly worktree?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
  /** The built-in engine it runs (`claude`, `codex`, ...): a preset engine has its own `engineId` but this family. */
  readonly engineFamily?: string
  readonly model?: string
  readonly statusKind: string
  readonly diffStats?: SlotDiffStats
  readonly pr?: SlotPrInfo
  readonly views: readonly SlotPanelView[]
  /** The one of `views` on screen, when exactly one is. */
  readonly activeView?: string
  /** Shows that view alone in `defaultNode`. */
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
  /** The column's place in the panel, 0 = leftmost. */
  readonly index: number
  readonly kind: string
  readonly title: string
  readonly branch?: string
  readonly repo?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
  /** The built-in engine it runs (`claude`, `codex`, ...): a preset engine has its own `engineId` but this family. */
  readonly engineFamily?: string
  readonly model?: string
  readonly statusKind: string
  readonly diffStats?: SlotDiffStats
  readonly todos?: { readonly done: number; readonly total: number }
  readonly pr?: SlotPrInfo
  readonly cost?: string
  /** The branch's commits ahead of its base, newest first. Only a component gets it. */
  readonly commits?: readonly SlotCommit[]
  /** Every session in the list. Only a component gets it. */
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

/** Interpolate `{{field}}` placeholders into plain text (never markup). */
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
