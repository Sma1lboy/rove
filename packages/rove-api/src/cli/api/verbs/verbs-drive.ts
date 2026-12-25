import { ENGINE_ACTIVITY_KINDS } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import { simpleRpc } from "../handlers/handler-helpers.ts"
import { PANE_GRAPHICS_VERB } from "../handlers/session/handlers-graphics.ts"
import { INTERRUPT_VERB } from "../handlers/session/handlers-interrupt.ts"
import {
  PANE_CLOSE_VERB,
  PANE_VERB,
  TAB_CLOSE_VERB,
  TAB_NEW_VERB,
  TAB_SPLIT_VERB,
} from "../handlers/session/handlers-pane.ts"
import { PANEL_SHOW_VERB } from "../handlers/session/handlers-panel.ts"
import { QUEUE_CANCEL_VERB, QUEUE_EDIT_VERB, QUEUE_SEND_VERB } from "../handlers/session/handlers-queue.ts"
import { RESUME_QUOTA_VERB } from "../handlers/session/handlers-resume-quota.ts"
import { TAB_ENGINE_VERB } from "../handlers/session/handlers-tab-engine.ts"
import { TAB_REVIVE_VERB } from "../handlers/session/handlers-tab-revive.ts"
import { WEB_VERB } from "../handlers/session/handlers-web.ts"
import { ROW_TOKEN_VERB } from "../handlers/task/handlers-row-token.ts"
import { DISPATCH_VERB, note, setActive } from "../handlers/task/handlers-tasks.ts"
import { INTERRUPTED_DISMISS_VERB, INTERRUPTED_LIST_VERB, INTERRUPTED_RESUME_VERB } from "../tabs/interrupted-turns.ts"
import { F } from "./flags.ts"
import { ApiError, helpStep } from "./types.ts"
import type { VerbSpec } from "./types.ts"
import { SEND_VERB } from "./verb-send.ts"

export const DRIVE_VERBS: readonly VerbSpec[] = [
  SEND_VERB,
  DISPATCH_VERB,
  INTERRUPT_VERB,
  RESUME_QUOTA_VERB,
  INTERRUPTED_LIST_VERB,
  INTERRUPTED_RESUME_VERB,
  INTERRUPTED_DISMISS_VERB,
  QUEUE_EDIT_VERB,
  QUEUE_CANCEL_VERB,
  QUEUE_SEND_VERB,
  {
    name: "note",
    group: "drive",
    summary:
      "File a one-line field note — a resolved, repo-level gotcha worth sharing. Appended to the repo's durable note store: every future session on this repo starts with it in its system prompt. It starts no turn in any running session (docs/design/dispatcher.md).",
    flags: [
      F.taskId(true),
      {
        name: "text",
        type: "string",
        required: true,
        placeholder: "TEXT",
        description: "One line: the verified conclusion another session could act on.",
      },
    ],
    handler: note,
  },
  {
    name: "note-list",
    group: "drive",
    summary:
      "Read a repo's accumulated field notes, newest first. Returns { notes } — each with the `id` note-delete takes.",
    flags: [F.repo(true)],
    handler: (ctx) => simpleRpc(ctx, "note.list", { repo: ctx.args.requireRepo("repo") }),
  },
  {
    name: "note-delete",
    group: "drive",
    summary:
      "Retire one field note by the id `note-list` reports. The note store is not an archive: its newest entries are injected into every fresh session on the repo, so a note whose fact has stopped being true keeps being handed to agents as if it still were. Returns { deleted } — false (not an error) when the id names nothing, which is also what an already-evicted note answers.",
    flags: [
      F.repo(true),
      { name: "id", type: "int", required: true, placeholder: "N", description: "Note id from `note-list`." },
    ],
    handler: (ctx) => simpleRpc(ctx, "note.delete", { repo: ctx.args.requireRepo("repo"), id: ctx.args.int("id") }),
  },
  PANE_VERB,
  PANE_CLOSE_VERB,
  PANE_GRAPHICS_VERB,
  TAB_CLOSE_VERB,
  TAB_NEW_VERB,
  TAB_SPLIT_VERB,
  TAB_REVIVE_VERB,
  TAB_ENGINE_VERB,
  PANEL_SHOW_VERB,
  WEB_VERB,
  {
    name: "notify",
    brief: "Show a toast in every attached Rove UI.",
    group: "drive",
    summary:
      "Show a toast in every attached Rove UI — broadcast over the daemon's notice.event channel. Agents/scripts use it to surface 'done / needs input / error' moments without touching the task's session. Returns `clients` (attached connections; 0 = no UI showed the toast). With --push it also reaches the owner's phone: the way a bot, routine or script tells the owner something while they are away.",
    flags: [
      {
        name: "title",
        type: "string",
        required: true,
        placeholder: "TEXT",
        description: "Toast text (one line).",
      },
      {
        name: "body",
        type: "string",
        placeholder: "TEXT",
        description: "Optional second line under the title — context, not a second message.",
      },
      {
        name: "kind",
        type: "string",
        default: "done",
        placeholder: "KIND",
        description:
          'Free-form kind tag. "done", "needs_input" and "error" get the TUI\'s severity styling/unread mark; any other value renders neutrally.',
      },
      F.taskId(false),
      {
        name: "source",
        type: "string",
        placeholder: "TAG",
        description:
          "Free-form origin tag (e.g. a bot name) recorded on the event and used as the phone notification's title. Defaults to the calling session's title.",
      },
      {
        name: "push",
        type: "bool",
        description:
          "Also send it to every phone and browser that turned on Web Push (Settings → Notifications → Notify when this page is closed), even while a Rove page is open. Not limited by any chat app's reply window. At most 6 per sender and 20 in total per hour: the reply has `pushed: true`, or `pushed: false` with `throttled`.",
      },
    ],
    handler: async (ctx) => {
      return simpleRpc(ctx, "notice.send", {
        title: ctx.args.str("title"),
        body: ctx.args.str("body"),
        kind: ctx.args.str("kind") ?? "done",
        taskId: ctx.args.str("task-id"),
        source: ctx.args.str("source"),
        fromTaskId: process.env.ROVE_TASK_ID,
        ...(ctx.args.bool("push") ? { push: true } : {}),
      })
    },
  },
  {
    name: "prompt",
    brief: "Ask the human for a line of text through an attached UI.",
    group: "drive",
    summary:
      "Ask the human for a line of text through the attached TUI's input dialog (mods' host-provided prompt). Blocks until answered, cancelled, or timed out; returns { value } or { cancelled, reason }. With no front-end attached it returns at once with reason `no-gui`.",
    flags: [
      {
        name: "title",
        type: "string",
        required: true,
        placeholder: "TEXT",
        description: "Dialog title (shown verbatim).",
      },
      { name: "placeholder", type: "string", placeholder: "TEXT", description: "Input placeholder." },
      { name: "initial", type: "string", placeholder: "TEXT", description: "Pre-filled input value." },
      {
        name: "timeout",
        type: "string",
        placeholder: "MS",
        description: "Give up after this many milliseconds (default 120000, max 600000).",
      },
    ],
    handler: async (ctx) => {
      const timeoutRaw = ctx.args.str("timeout")
      const timeoutMs = timeoutRaw ? Number.parseInt(timeoutRaw, 10) : undefined
      return simpleRpc(ctx, "ui.prompt", {
        title: ctx.args.str("title"),
        placeholder: ctx.args.str("placeholder"),
        initial: ctx.args.str("initial"),
        ...(timeoutMs && Number.isFinite(timeoutMs) ? { timeoutMs } : {}),
      })
    },
  },
  {
    name: "engine-report",
    brief: "Report an engine-activity event for a task, as the built-in hooks do.",
    group: "drive",
    summary:
      "Report a normalized engine-activity verb for a task — the public face of the same engine.reportEvent RPC the built-in hook adapters use. Lets a mod-contributed engine (or any wrapper script) drive the sidebar badge, attention inbox, and mod event stream without a built-in hook adapter. Kinds: session-start|turn-start|turn-complete|turn-failed|turn-interrupted|awaiting-input|session-end (state kinds) plus tool-pre|tool-post|tool-failed|pre-compact|post-compact|subagent-start|subagent-stop (mod-only).",
    flags: [
      F.taskId(false),
      {
        name: "kind",
        type: "enum",
        values: ENGINE_ACTIVITY_KINDS,
        required: true,
        placeholder: "KIND",
        description: "Normalized activity verb (see summary). Unknown kinds are rejected.",
      },
      {
        name: "engine",
        type: "string",
        placeholder: "ID",
        description: "Engine id producing the report (a mod engine id, or a built-in vendor).",
      },
      {
        name: "tab",
        type: "string",
        placeholder: "TAB",
        description: "Terminal tab id the session runs in (defaults to $ROVE_TAB_ID / $ROVE_TAB_ID).",
      },
      {
        name: "detail",
        type: "string",
        placeholder: "JSON",
        description: 'Optional detail JSON, e.g. \'{"failure":"rate_limit"}\' or \'{"waiting":"input"}\'.',
      },
    ],
    handler: async (ctx) => {
      const taskId = ctx.args.str("task-id") ?? process.env.ROVE_TASK_ID
      const tabId = ctx.args.str("tab") ?? process.env.ROVE_TAB_ID
      const detailRaw = ctx.args.str("detail")
      let detail: unknown
      if (detailRaw !== undefined) {
        try {
          detail = JSON.parse(detailRaw)
        } catch {
          throw new ApiError("--detail must be valid JSON", "BAD_FLAG", helpStep("engine-report"))
        }
      }
      if (!taskId && ctx.caller.cwd === undefined) {
        throw new ApiError("no target task: pass --task-id (this caller has no cwd to map)", "MISSING_TARGET")
      }
      return simpleRpc(ctx, "engine.reportEvent", {
        kind: ctx.args.str("kind"),
        ...(taskId ? { taskId } : { cwd: ctx.caller.cwd }),
        ...(ctx.args.str("engine") ? { engine: ctx.args.str("engine") } : {}),
        ...(tabId ? { tabId } : {}),
        ...(detail !== undefined ? { detail } : {}),
      })
    },
  },
  ROW_TOKEN_VERB,
  {
    name: "set-active",
    group: "drive",
    summary: "Set the shared active task (the focus every Tasks pane highlights). Pass --none to clear.",
    flags: [
      F.taskId(false),
      { name: "none", type: "bool", description: "Clear the active task instead of setting one." },
    ],
    handler: setActive,
  },
]
