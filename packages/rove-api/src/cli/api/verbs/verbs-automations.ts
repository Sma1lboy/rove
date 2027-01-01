import {
  AUTOMATION_EVENT_KINDS,
  PRECHECK_FIRE_ON,
  type PrecheckFireOn,
  ROUTINE_RESPONSE_MAX_CHARS,
  engineQueue,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { simpleRpc } from "../handlers/handler-helpers.ts"
import { assertEngineAcceptsModel, engineListIds, taskEngine } from "../handlers/session/handlers-engines.ts"
import { requirePromptText } from "../handlers/task/handlers-tasks.ts"
import { createEngineFields, updateEngineFields } from "../runtime/routine-engine-fields.ts"
import {
  ENV_ISOLATION_CREATE_FLAGS,
  ENV_ISOLATION_UPDATE_FLAGS,
  envAllowPayload,
} from "../runtime/routine-env-fields.ts"
import { EVENT_FLAGS, eventTriggersPayload } from "../runtime/routine-event-fields.ts"
import { F } from "./flags.ts"
import { ApiError, type VerbSpec } from "./types.ts"

const FALLBACK_FLAG = {
  name: "engine-fallback",
  type: "string",
  placeholder: "LIST",
  description:
    "Ordered engine-list IDs with optional :model, comma separated. Empty disables fallback, inherit uses the global engineFallback.",
} as const

async function fallbackPayload(ctx: import("./types.ts").VerbContext) {
  if (!ctx.args.present("engine-fallback")) return {}
  const raw = ctx.args.str("engine-fallback")?.trim() ?? ""
  if (raw === "inherit") return { engineFallback: null }
  const ids = await engineListIds()
  let queue: ReturnType<typeof engineQueue>
  try {
    queue = engineQueue(raw)
  } catch (error) {
    throw new ApiError(String(error), "BAD_FLAG")
  }
  for (const choice of queue) {
    if (!ids.includes(choice.vendor)) throw new ApiError(`unknown engine: ${choice.vendor}`, "BAD_FLAG")
    if (choice.model) assertEngineAcceptsModel(taskEngine(choice), choice.model, ["api", "engine-list"])
  }
  return { engineFallback: raw }
}

const SCHEDULE_FLAG = {
  name: "schedule",
  type: "string",
  placeholder: "CRON",
  description:
    "Five-field cron in the daemon host's local time, e.g. '0 9 * * MON-FRI'. Optional when --event or --webhook is set; '' on update clears it.",
} as const

const PRECHECK_FLAGS = [
  {
    name: "precheck",
    type: "string",
    placeholder: "CMD",
    description:
      "Shell command run in the repo BEFORE the engine starts. Non-zero exit skips the run without spawning an agent — the cheap way to avoid burning a turn when nothing changed.",
  },
  {
    name: "precheck-timeout",
    type: "int",
    placeholder: "SEC",
    default: "120",
    description: "Seconds before the precheck is killed and the run skipped.",
  },
  {
    name: "precheck-fire-on",
    type: "enum",
    values: PRECHECK_FIRE_ON,
    placeholder: "WHEN",
    default: "pass",
    description:
      "When the precheck starts a run: pass (exit 0, the default), change (exit state or stdout differs from the last check), recover (failing → passing), break (passing → failing; a first check that fails counts). The previous result reaches the precheck as ROVE_PRECHECK_PREV_STATE/EXIT/STDOUT/AT and, outside pass, the session prompt.",
  },
] as const

const SCRIPT_FLAGS = [
  {
    name: "script",
    type: "string",
    placeholder: "CMD",
    description:
      "Run this shell command in the repo instead of an engine: no task, no worktree, no agent turn. Exit 0 records `ran`, exit 3 (what `send --if-runnable` and `should-run` exit with on a skip) `skipped_blocked` with the verdict printed on stdout (ending in another JSON answer, as a command with failed items does, it is `script_failed`), anything else `script_failed`; non-empty stdout (last 4000 chars) is the run's response. Replaces --prompt and the engine flags. '' on update turns it back into a prompt routine.",
  },
  {
    name: "script-timeout",
    type: "int",
    placeholder: "SEC",
    default: "120",
    description: "Seconds before the script is killed and the run recorded as script_failed (max 600).",
  },
] as const

const NOTIFY_FLAG = {
  name: "notify",
  type: "bool",
  description:
    "Hand every run's response, and runs that need a human, to the bound chat channel's agent (`rove weixin login`), which decides what to tell you. Off by default.",
} as const

function scriptPayload(ctx: Parameters<VerbSpec["handler"]>[0]): Record<string, unknown> {
  if (!ctx.args.present("script")) {
    if (ctx.args.present("script-timeout"))
      throw new ApiError(
        "--script-timeout requires --script (pass the command again to change its timeout)",
        "BAD_FLAG",
      )
    return {}
  }
  const command = ctx.args.str("script")
  if (command === undefined) return { script: null }
  return { script: { command, timeoutSeconds: ctx.args.int("script-timeout") ?? 120 } }
}

const GRACE_FLAG = {
  name: "grace",
  type: "uint",
  placeholder: "MIN",
  default: "60",
  description:
    "How late a missed occurrence may still run when the daemon was down. Only the most recent missed occurrence is ever run.",
} as const

const WEBHOOK_FLAG = {
  name: "webhook",
  type: "bool",
  description:
    "Also fire on a signed POST to the web server's /hooks/routines/<id> (GitHub's X-Hub-Signature-256). Turning it on generates the secret, shown as .webhook.secret; paste it into the GitHub webhook with content type application/json. The precheck still runs, with ROVE_WEBHOOK_EVENT and ROVE_WEBHOOK_ACTION set, and the prompt starts with what fired it. Off again forgets the secret.",
} as const

const PERSISTENT_FLAG = {
  name: "persistent-session",
  type: "bool",
  description:
    "Re-deliver into ONE standing task instead of a fresh worktree per run — for a routine that needs yesterday's context (a trend check). Its task is folded behind the sidebar's routine count row. Leave off for a routine that EDITS code: a week of runs on one branch is a branch nobody can land.",
} as const

const NEW_CONVERSATION_FLAG = {
  name: "new-conversation",
  type: "bool",
  description:
    "With --persistent-session: every run starts a new conversation in the standing task (same worktree and files) instead of reopening the last one. For a routine that works a queue and needs no memory of earlier runs; refused without --persistent-session.",
} as const

const MODEL_FLAG = {
  name: "model",
  type: "string",
  placeholder: "MODEL",
  description:
    "Model every run's engine launches on, in the engine's own spelling (`engine-list` shows suggestions). Rejected (BAD_MODEL) on an engine that declares no model flag.",
} as const

const EFFORT_FLAG = {
  name: "effort",
  type: "string",
  placeholder: "LEVEL",
  description:
    "Reasoning effort every run's engine launches at. Validated against the engine's declared levels (BAD_EFFORT otherwise).",
} as const

const TARGET_FLAGS = [
  {
    name: "target-task",
    type: "string",
    placeholder: "ID",
    description:
      "Existing task id. Requires --target-tab; never creates or revives a session, except that a stopped bot is started. Pass both empty to clear on update.",
  },
  {
    name: "target-tab",
    type: "string",
    placeholder: "TAB",
    description: "Exact existing engine tab id, e.g. tab-2. Requires --target-task.",
  },
] as const

function targetPayload(ctx: Parameters<VerbSpec["handler"]>[0]): Record<string, unknown> {
  const hasTask = ctx.args.present("target-task")
  const hasTab = ctx.args.present("target-tab")
  if (!hasTask && !hasTab) return {}
  if (!hasTask || !hasTab) throw new ApiError("--target-task and --target-tab must be supplied together", "BAD_FLAG")
  const taskId = ctx.args.str("target-task")
  const tabId = ctx.args.str("target-tab")
  if (!taskId && !tabId) return { target: null }
  if (!taskId || !tabId) throw new ApiError("both target values must be nonempty, or both empty to clear", "BAD_FLAG")
  return { target: { kind: "existing-tab", taskId, tabId } }
}

function precheckPayload(ctx: Parameters<VerbSpec["handler"]>[0]): Record<string, unknown> {
  if (!ctx.args.present("precheck")) {
    for (const flag of ["precheck-timeout", "precheck-fire-on"])
      if (ctx.args.present(flag))
        throw new ApiError(`--${flag} requires --precheck (pass the command again to change it)`, "BAD_FLAG")
    return {}
  }
  const command = ctx.args.str("precheck")
  if (command === undefined) return { precheck: null }
  const fireOn = ctx.args.enumOf<PrecheckFireOn>("precheck-fire-on")
  return {
    precheck: {
      command,
      timeoutSeconds: ctx.args.int("precheck-timeout") ?? 120,
      ...(fireOn && fireOn !== "pass" ? { fireOn } : {}),
    },
  }
}

export const ROUTINE_VERBS: readonly VerbSpec[] = [
  {
    name: "routine-list",
    group: "routine",
    summary: "List scheduled and event-driven routines with their triggers and next run time.",
    flags: [
      {
        name: "mode",
        type: "enum",
        values: ["schedule", "event", "hybrid"],
        placeholder: "MODE",
        description: "Filter routines by trigger mode (schedule, event, or hybrid).",
      },
    ],
    handler: (ctx) => {
      const mode = ctx.args.enumOf<"schedule" | "event" | "hybrid">("mode")
      return simpleRpc(ctx, "automation.list", mode ? { mode } : {})
    },
  },
  {
    name: "routine-create",
    group: "routine",
    summary:
      "Create a scheduled and/or event-driven routine. Pass --schedule (five-field cron), --event (ci_failed, pr_review_requested, issue_opened, webhook, local), --webhook, or combine them. Each firing creates a fresh task (worktree + engine, or with --no-repo a directory session), delivers into an existing conversation (--target-task + --target-tab), or runs --script with no engine. An enabled routine keeps the daemon alive.",
    flags: [
      {
        ...F.repo(false),
        description:
          "Repo root (git toplevel) every run works in. Relative paths resolve against $PWD. Required unless --no-repo.",
      },
      {
        name: "no-repo",
        type: "bool",
        description:
          "A routine with no project: each run works in its own directory (<home>/.rove/routines/<id>) and its session sits in the sidebar's Ungrouped group. Takes no --base-branch.",
      },
      { name: "name", type: "string", required: true, placeholder: "N", description: "Routine name." },
      F.prompt(false, "Text delivered to the selected conversation or a new session. Required unless --script."),
      F.promptFile(),
      SCHEDULE_FLAG,
      ...EVENT_FLAGS,
      {
        ...F.vendor(),
        description:
          "Engine every run launches. Omitted with --model/--effort: the repo's default engine (falling back to the built-in default) is resolved, validated and stored. Omitted without pins: runs launch the built-in default engine.",
      },
      FALLBACK_FLAG,
      MODEL_FLAG,
      EFFORT_FLAG,
      {
        name: "base-branch",
        type: "string",
        placeholder: "B",
        description: "Base ref each run's worktree branches from.",
      },
      ...PRECHECK_FLAGS,
      ...SCRIPT_FLAGS,
      NOTIFY_FLAG,
      WEBHOOK_FLAG,
      GRACE_FLAG,
      PERSISTENT_FLAG,
      NEW_CONVERSATION_FLAG,
      ...ENV_ISOLATION_CREATE_FLAGS,
      ...TARGET_FLAGS,
      { name: "disabled", type: "bool", description: "Create it paused instead of active." },
    ],
    handler: async (ctx) => {
      const noRepo = ctx.args.bool("no-repo") === true
      const hasRepo = ctx.args.str("repo") !== undefined
      if (noRepo && hasRepo) throw new ApiError("--repo and --no-repo conflict — pass one", "CONFLICTING_FLAGS")
      if (!noRepo && !hasRepo) throw new ApiError("pass exactly one of --repo PATH or --no-repo", "MISSING_FLAG")
      const repo = noRepo ? undefined : ctx.args.requireRepo("repo")
      const script = scriptPayload(ctx)
      if (script.script && ctx.args.promptText() !== undefined)
        throw new ApiError("pass --prompt or --script, not both", "BAD_FLAG")
      const schedule = ctx.args.str("schedule")
      const events = eventTriggersPayload(ctx)
      const envAllow = envAllowPayload(ctx)
      const webhook = ctx.args.bool("webhook") === true
      if (!schedule && !events.eventTriggers?.length && !webhook) {
        throw new ApiError("pass --schedule, --event, or --webhook", "MISSING_FLAG")
      }
      return simpleRpc(ctx, "automation.create", {
        ...(repo ? { repo } : {}),
        name: ctx.args.require("name"),
        ...(script.script ? script : { prompt: requirePromptText(ctx, "routine-create") }),
        ...(schedule ? { schedule } : {}),
        ...(events.eventTriggers?.length ? { eventTriggers: events.eventTriggers } : {}),
        ...(ctx.args.bool("notify") ? { notify: true } : {}),
        ...(webhook ? { webhook: true } : {}),
        ...(await fallbackPayload(ctx)),
        ...(await createEngineFields(ctx, repo)),
        ...(ctx.args.str("base-branch") ? { baseRef: ctx.args.str("base-branch") } : {}),
        ...precheckPayload(ctx),
        ...targetPayload(ctx),
        ...(ctx.args.nonNegativeInt("grace") !== undefined
          ? { missedRunGraceMinutes: ctx.args.nonNegativeInt("grace") }
          : {}),
        ...(ctx.args.bool("persistent-session") ? { persistentSession: true } : {}),
        ...(ctx.args.bool("new-conversation") ? { newConversation: true } : {}),
        ...(ctx.args.bool("scrub-env") ? { scrubEnv: true } : {}),
        ...(envAllow.envAllow?.length ? { envAllow: envAllow.envAllow } : {}),
        ...(ctx.args.bool("disabled") ? { enabled: false } : {}),
      })
    },
  },
  {
    name: "routine-update",
    group: "routine",
    summary:
      "Change a routine. A new --schedule re-anchors its next run (--schedule '' clears it if an event/webhook trigger remains); --event sets or clears ('' ) event triggers; --precheck '' clears the precheck; --enabled false pauses it (disabling the last active one releases the daemon's keep-alive hold) and --enabled true resumes it.",
    flags: [
      { name: "id", type: "string", required: true, placeholder: "ID", description: "Routine id." },
      { name: "name", type: "string", placeholder: "N", description: "New name." },
      F.prompt(false, "New prompt."),
      F.promptFile(),
      SCHEDULE_FLAG,
      ...EVENT_FLAGS,
      {
        ...F.vendor(),
        type: "string",
        description:
          "New engine vendor. Switching a standing routine resets omitted model and effort pins and restarts its engine on the next run. Empty clears it (before binding an existing target). While model/effort stay pinned, a cleared vendor is re-resolved from the repo default and stored.",
      },
      FALLBACK_FLAG,
      { ...MODEL_FLAG, description: `${MODEL_FLAG.description} '' clears it.` },
      { ...EFFORT_FLAG, description: `${EFFORT_FLAG.description} '' clears it.` },
      { name: "base-branch", type: "string", placeholder: "B", description: "New base ref ('' to clear)." },
      ...PRECHECK_FLAGS,
      ...SCRIPT_FLAGS,
      { ...NOTIFY_FLAG, placeholder: "BOOL" },
      { ...WEBHOOK_FLAG, placeholder: "BOOL" },
      GRACE_FLAG,
      PERSISTENT_FLAG,
      { ...NEW_CONVERSATION_FLAG, placeholder: "BOOL" },
      ...ENV_ISOLATION_UPDATE_FLAGS,
      ...TARGET_FLAGS,
      { name: "enabled", type: "bool", placeholder: "BOOL", description: "false pauses the routine, true resumes it." },
    ],
    handler: async (ctx) => {
      const id = ctx.args.require("id")
      return simpleRpc(ctx, "automation.update", {
        id,
        ...(ctx.args.str("name") !== undefined ? { name: ctx.args.str("name") } : {}),
        ...(ctx.args.promptText() !== undefined ? { prompt: ctx.args.promptText() } : {}),
        ...(ctx.args.present("schedule") ? { schedule: ctx.args.str("schedule") ?? null } : {}),
        ...eventTriggersPayload(ctx),
        ...(await fallbackPayload(ctx)),
        ...(await updateEngineFields(ctx, id)),
        ...(ctx.args.present("base-branch") ? { baseRef: ctx.args.str("base-branch") ?? null } : {}),
        ...precheckPayload(ctx),
        ...scriptPayload(ctx),
        ...(ctx.args.present("notify") ? { notify: ctx.args.bool("notify") ?? true } : {}),
        ...(ctx.args.present("webhook") ? { webhook: ctx.args.bool("webhook") ?? true } : {}),
        ...targetPayload(ctx),
        ...(ctx.args.nonNegativeInt("grace") !== undefined
          ? { missedRunGraceMinutes: ctx.args.nonNegativeInt("grace") }
          : {}),
        ...(ctx.args.present("persistent-session")
          ? { persistentSession: ctx.args.bool("persistent-session") ?? true }
          : {}),
        ...(ctx.args.present("new-conversation") ? { newConversation: ctx.args.bool("new-conversation") ?? true } : {}),
        ...(ctx.args.present("scrub-env") ? { scrubEnv: ctx.args.bool("scrub-env") ?? true } : {}),
        ...envAllowPayload(ctx),
        ...(ctx.args.present("enabled") ? { enabled: ctx.args.bool("enabled") ?? true } : {}),
      })
    },
  },
  {
    name: "routine-delete",
    group: "routine",
    summary: "Delete a routine and its run history. Tasks it already created are untouched.",
    flags: [{ name: "id", type: "string", required: true, placeholder: "ID", description: "Routine id." }],
    handler: (ctx) => simpleRpc(ctx, "automation.delete", { id: ctx.args.require("id") }),
  },
  {
    name: "routine-run-now",
    brief: "Run a routine immediately, skipping its precheck.",
    group: "routine",
    summary:
      "Run a routine immediately, skipping its precheck (asking for it IS the answer). Does not shift its schedule.",
    flags: [{ name: "id", type: "string", required: true, placeholder: "ID", description: "Routine id." }],
    handler: (ctx) => simpleRpc(ctx, "automation.runNow", { id: ctx.args.require("id") }),
  },
  {
    name: "routine-respond",
    group: "routine",
    summary: `Report this run's result. Every delivered routine prompt starts with a [ROVE ROUTINE] line naming its run; this is the routine-flavoured spelling of \`report --delivery <id> --outcome done --summary <text>\` and writes the same delivery report, so \`deliveries\` shows it too. One response per run — responding again replaces it. Cap ${ROUTINE_RESPONSE_MAX_CHARS} characters; markdown renders on the Routines page.`,
    flags: [
      {
        name: "run",
        type: "string",
        required: true,
        placeholder: "RUN_ID",
        description: "Run id from the [ROVE ROUTINE] line.",
      },
      {
        name: "text",
        type: "string",
        placeholder: "TEXT",
        description: "The response. Exactly one of --text / --prompt-file.",
      },
      {
        ...F.promptFile(),
        description:
          "Read the response from this file (`-` = stdin) — use it for anything multi-line or with backticks/$vars.",
      },
    ],
    handler: async (ctx) => {
      const runId = ctx.args.require("run")
      const inline = ctx.args.str("text")
      const file = ctx.args.promptText()
      if (inline !== undefined && file !== undefined) {
        throw new ApiError("pass --text or --prompt-file, not both", "BAD_FLAG")
      }
      const text = inline ?? file
      if (text === undefined) throw new ApiError("--text (or --prompt-file) is required", "MISSING_FLAG")
      if (text.length > ROUTINE_RESPONSE_MAX_CHARS) {
        throw new ApiError(
          `response is ${text.length} characters; the cap is ${ROUTINE_RESPONSE_MAX_CHARS}`,
          "RESPONSE_TOO_LARGE",
          { hint: "Summarize: lead with the conclusion, link or name the files that hold the detail." },
        )
      }
      const res = (await simpleRpc(ctx, "automation.respond", { runId, text })) as { run: unknown }
      if (res.run === null) {
        throw new ApiError(`no routine run ${runId}`, "RUN_NOT_FOUND", {
          hint: "Copy the id from the [ROVE ROUTINE] line of the prompt you were given; `routine-runs --id <routine>` lists run ids.",
        })
      }
      return res
    },
  },
  {
    name: "routine-emit",
    brief: "Emit an event that fires matching event-driven routines.",
    group: "routine",
    summary:
      "Emit a local or custom event into the daemon to fire matching enabled event-driven routines (e.g. from a git hook, CI script, or agent). Runs each matched routine's precheck with ROVE_EVENT_* env vars.",
    flags: [
      {
        name: "event",
        type: "string",
        required: true,
        placeholder: "NAME",
        description: "Event name (e.g. 'ci_failed', 'issue_opened', 'deploy.finished').",
      },
      {
        name: "kind",
        type: "enum",
        values: AUTOMATION_EVENT_KINDS,
        placeholder: "KIND",
        description:
          "Event trigger kind to match. Defaults to --event when it names a built-in kind, otherwise 'local'.",
      },
      { ...F.repo(false), description: "Scope matching to routines on this repo (plus projectless routines)." },
      { name: "id", type: "string", placeholder: "ID", description: "Target one specific routine id." },
      { name: "action", type: "string", placeholder: "ACTION", description: "Optional event action (e.g. 'opened')." },
      { name: "branch", type: "string", placeholder: "BRANCH", description: "Optional branch name." },
      { name: "url", type: "string", placeholder: "URL", description: "Optional link to the triggering PR/issue/run." },
      { name: "detail", type: "string", placeholder: "TEXT", description: "Optional one-line detail for the prompt." },
    ],
    handler: (ctx) => {
      const repo = ctx.args.str("repo") !== undefined ? ctx.args.requireRepo("repo") : undefined
      return simpleRpc(ctx, "automation.emitEvent", {
        event: ctx.args.require("event"),
        ...(ctx.args.enumOf("kind") ? { kind: ctx.args.enumOf("kind") } : {}),
        ...(repo ? { repo } : {}),
        ...(ctx.args.str("id") ? { id: ctx.args.str("id") } : {}),
        ...(ctx.args.str("action") ? { action: ctx.args.str("action") } : {}),
        ...(ctx.args.str("branch") ? { branch: ctx.args.str("branch") } : {}),
        ...(ctx.args.str("url") ? { url: ctx.args.str("url") } : {}),
        ...(ctx.args.str("detail") ? { detail: ctx.args.str("detail") } : {}),
      })
    },
  },
  {
    name: "routine-runs",
    group: "routine",
    summary:
      "Run history, newest first. Statuses: dispatched, revived (standing session respawned — files kept, conversation did not), skipped_cancelled (disabled, changed or stopped before delivery), skipped_precheck (nothing to do), skipped_blocked (should-run refused the tick: `blocked` is the verdict {reason, detail?, until?, gateIds?} — busy, awaiting-owner, report-missing, quota, awaiting-permission; not an alarm, the cause is already in the Inbox; a manual run-now bypasses it), skipped_missed, skipped_unavailable, ran / script_failed (a --script routine: exit 0 or not; stdout is the response), dispatch_failed (also a should-run refusal for engine-dead or engine-error, which have no Inbox row of their own: it keeps `blocked` and raises the routine alarm). Each run carries `deliveryId`, `deliveryStatus` (awaiting|reported|missing|quiet: the turn completed with nothing to report) and `response` ({text, at}) once its agent reported (routine-respond or report).",
    flags: [{ name: "id", type: "string", required: true, placeholder: "ID", description: "Routine id." }],
    handler: (ctx) => simpleRpc(ctx, "automation.runs", { id: ctx.args.require("id") }),
  },
]
