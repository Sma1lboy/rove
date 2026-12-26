/**
 * The SINGLE source of the mod-facing catalogs: the daemon imports these
 * constants via the `./contract` subpath, so it and SDK consumers can't
 * disagree. Channel PAYLOAD types stay host-side (reach mods as `unknown`).
 */

/** Every event a mod can subscribe to via `[[events]]`. */
export const MOD_EVENT_NAMES = [
  // Product layer
  "task.created",
  "task.deleted",
  "task.changed",
  "task.landed",
  "task.pr-changed",
  "worktree.created",
  "issue.changed",
  "note.filed",
  "message.delivered",
  "attention.handled",
  // Scheduled automations (one event per run outcome)
  "automation.dispatched",
  "automation.skipped",
  "automation.failed",
  // Quota auto-resume lifecycle
  "quota.exhausted",
  "quota.resumed",
  // Hosted PTY child died abnormally (clean exits are never recorded)
  "session.exited",
  // Mod registry transitions (delivered only to the affected mod)
  "mod.enabled",
  "mod.disabled",
  // Reduced activity-state transitions (deduped per task+tab)
  "agent.turn-complete",
  "agent.permission-needed",
  "agent.rate-limited",
  "agent.rate-limit-recovered",
  "agent.error",
  "agent.running",
  "agent.idle",
  // Agent lifecycle (one event per engine hook report)
  "session.start",
  "session.end",
  "turn.prompt",
  "turn.complete",
  "turn.failed",
  "turn.interrupted",
  "tool.pre",
  "tool.post",
  "tool.failed",
  "attention.permission",
  "attention.question",
  "context.pre-compact",
  "context.post-compact",
  "subagent.start",
  "subagent.stop",
  // UI layer (reported by the TUI; async observers)
  "file.will-open",
  "file.opened",
  "file.closed",
  "task.opened",
  "project.opened",
  "tab.opened",
  "tab.closed",
] as const

export type ModEventName = (typeof MOD_EVENT_NAMES)[number]

/** The task block embedded in event envelopes that map to a task. */
export interface ModEventTask {
  readonly id: string
  readonly title?: string
  readonly repo?: string
  readonly branch?: string
  readonly worktreePath?: string
  readonly vendor?: string
  readonly status?: string
}

/** The JSON in `ROVE_MOD_EVENT_JSON` — one fired event. */
export interface ModEventEnvelope {
  readonly event: ModEventName
  readonly taskId?: string
  readonly task?: ModEventTask
  /** Engine vendor for agent-layer events (e.g. "claude", "codex"). */
  readonly vendor?: string
  readonly tabId?: string
  readonly sessionId?: string
  /** Per-event payload — see docs/MOD-AUTHORING.md's event catalog. */
  readonly detail?: Record<string, unknown>
  /** Epoch millis when the host fired the event. */
  readonly at?: number
}

/** One newline-delimited JSON frame on the daemon socket. */
export type DaemonFrame =
  | { readonly type: "request"; readonly id: string; readonly name: string; readonly payload?: unknown }
  | {
      readonly type: "response"
      readonly id: string
      readonly name?: string
      readonly payload?: unknown
      readonly error?: { readonly message: string; readonly code?: string }
    }
  | { readonly type: "event"; readonly name: string; readonly payload: unknown }

/**
 * Broadcast channels a socket client can subscribe to. Payload shapes are
 * host-versioned (see rove-daemon channels.ts); treat them as `unknown`
 * and validate what you read.
 */
export const DAEMON_CHANNELS = [
  "task.snapshot",
  "issue.snapshot",
  "tabs.changed",
  "row.status",
  "dispatch.snapshot",
  "active-task",
  "update",
  "engine-state",
  "attention.inbox",
  "gates",
  "participants",
  "ui-prefs",
  "keybindings",
  "state",
  "machines",
  "connectors",
  "task.jobs",
  "task.tokens",
  "worktree.changes",
  "transcript.activity",
  "session.deliver",
  "tab.open",
  "tab.close",
  "tab.rename",
  "tab.add",
  "engine.lifecycle",
  "engine.event",
  "notice.event",
  "panel.show",
  "usage.snapshot",
  "usage.context",
  "ui.prompt",
  "graphics.write",
  "mod.ui",
  "spaces",
  "space.data",
  "space.sessions",
  "space.runs",
  "space.check",
  "space.ask",
] as const

export type DaemonChannelName = (typeof DAEMON_CHANNELS)[number]

export {
  MOD_TONES,
  MOD_TREE_MAX_NODES,
  MOD_TREE_MAX_MENU_ENTRIES,
  MOD_TREE_MAX_DEPTH,
  MOD_TEXT_MAX,
  MOD_LABEL_MAX,
  MOD_INPUT_MAX,
  MOD_KEY_PATTERN,
  MOD_PANE_ID_PATTERN,
  MOD_TITLE_MAX,
  validateModTree,
  parseModUiPayload,
  type ModTone,
  type ModSpace,
  type ModBox,
  type ModText,
  type ModButton,
  type ModMenu,
  type ModMenuItem,
  type ModMenuOther,
  type ModInput,
  type ModNode,
  type ModTreeResult,
  type ModPaneView,
} from "./mod-tree.ts"
export * from "./widget.ts"
export * from "./widget-check.ts"
/**
 * Version of the verb contract — verb names, params, results, error codes —
 * served identically by `rove api`, the daemon's `api.invoke` request and the
 * bridge's `api.invoke` op. Bumped when any of those change incompatibly.
 */
export const ROVE_API_VERSION = 3

/** A refusal on every transport: a stable `code`, plus recovery data when the verb has it. */
export interface ApiErrorBody {
  readonly code: string
  readonly message: string
  /** What to do next, in prose. */
  readonly hint?: string
  /** Argv for the same `rove` executable that recovers, runnable verbatim. */
  readonly nextCommandArgs?: readonly string[]
  /** Refusal data, e.g. the tasks a `PARTIAL_FANOUT` did create. */
  readonly [key: string]: unknown
}

/** One verb call's outcome, identical over the CLI (`--envelope`), the daemon socket and the bridge. */
export type ApiEnvelope<T = unknown> =
  | { readonly apiVersion: number; readonly ok: true; readonly result: T }
  | { readonly apiVersion: number; readonly ok: false; readonly error: ApiErrorBody }

/**
 * Verb params keyed by flag name (`task-id`, not `taskId`), typed as the
 * verb's `rove api schema --verb` describes. A `csv` flag takes an array.
 */
export type ApiParams = Readonly<Record<string, string | number | boolean | readonly string[]>>
export * from "./space.ts"
export * from "./space-rules.ts"
export * from "./space-page.ts"
export { MemorySpace } from "./space-memory.ts"
