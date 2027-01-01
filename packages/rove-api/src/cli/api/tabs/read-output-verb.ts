import { daemonOf } from "../handlers/handler-helpers.ts"
import { resolveActiveTaskId } from "../runtime/runtime.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "../verbs/types.ts"
import {
  DEFAULT_PAGE_MESSAGES,
  DEFAULT_TAIL_LINES,
  MAX_PAGE_MESSAGES,
  type ReadSourceArg,
  TERMINAL_TAIL_LINES,
} from "./read-output-page.ts"
import { readOutputFromDaemon } from "./read-output.ts"

async function handleReadOutput(ctx: VerbContext): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const taskId = ctx.args.str("task-id") ?? (await resolveActiveTaskId(daemon))
  if (!taskId) throw new ApiError("no --task-id given and no active task — pass --task-id", "MISSING_TARGET")
  const final = ctx.args.bool("final") ?? false
  const paged = ["cursor", "limit"].find((name) => ctx.args.str(name) !== undefined)
  if (final && paged)
    throw new ApiError(`--final reads one message; drop --${paged}`, "BAD_FLAG", helpStep("read-output"))
  return readOutputFromDaemon(daemon, {
    taskId,
    final,
    tab: ctx.args.str("tab"),
    session: ctx.args.str("session"),
    source: ctx.args.enumOf<ReadSourceArg>("source"),
    cursor: ctx.args.str("cursor"),
    limit: ctx.args.int("limit"),
    isTaskRunning: (id, argv, scope) => ctx.runtime.isTaskRunning(id, argv, scope),
  })
}

export const READ_OUTPUT_VERB: VerbSpec = {
  name: "read-output",
  brief: "Read what a task's engine did; --final returns only its last message.",
  group: "read",
  summary:
    "Read what a task's engine is doing, newest first, as bounded JSON: the engine's own structured history when available, else a labeled terminal tail (typed fallbackReason). The first page is the LATEST — the last --limit messages or terminal lines. `cursor` pages forward and, once caught up, is the poll point: re-read with it to get only what the session wrote since (pair with `watch` to know when). `olderCursor` pages back through history. --tab tab-N reads one exact tab: its own conversation when it is an engine tab with one, else its terminal. --final returns only the last assistant message, the cheap way to read what a finished task concluded, and what the person answered it on the way. Read-only — never attaches or types; the cursor stays pinned to one source/session/tab (SOURCE_CHANGED when it moved). A history read also carries `engineError` when the engine's screen ends on an error row it never wrote to its transcript (a turn that failed before replying). A bot's first page (no --cursor, no --source) carries `startedOver: true` when a conversation in its home ended before the one shown began (after /clear).",
  flags: [
    {
      name: "task-id",
      type: "string",
      placeholder: "ID",
      description: "Target task id (defaults to the active task).",
    },
    {
      name: "tab",
      type: "string",
      placeholder: "TAB",
      description:
        "Read exactly this tab (e.g. tab-3, ids from `get-task` .tabs[]) instead of the task's engine: an engine tab's own pinned conversation when it has one, else that tab's terminal.",
    },
    {
      name: "session",
      type: "string",
      placeholder: "ID",
      description:
        "Read this earlier conversation of the task: the `sessionId` a `search` match carries. A conversation of another task is refused (HISTORY_REQUIRED).",
    },
    {
      name: "source",
      type: "enum",
      values: ["auto", "history", "terminal"],
      default: "auto",
      description:
        "auto = structured history else terminal fallback; history = require structured (typed error instead of fallback); terminal = bounded terminal tail.",
    },
    {
      name: "cursor",
      type: "string",
      placeholder: "C",
      description:
        "Opaque `cursor` (forward / poll) or `olderCursor` (back) from a previous page. Pinned to that page's source, session and tab.",
    },
    {
      name: "final",
      type: "bool",
      description:
        "Return only `.final` ({ index, at, text }): the last message the engine wrote, up to 16k characters with the middle of a longer one left out (null when it wrote none). `.answered` ({ at, questions, answer }) lists what the person already answered when the engine asked in its question card, so do not ask it again or say it was never asked. An engine with no structured history answers with its terminal tail as usual.",
    },
    {
      name: "limit",
      type: "int",
      placeholder: "N",
      description: `Page size: history messages (default ${DEFAULT_PAGE_MESSAGES}, max ${MAX_PAGE_MESSAGES}) or terminal lines (default ${DEFAULT_TAIL_LINES}, max ${TERMINAL_TAIL_LINES}).`,
    },
  ],
  handler: handleReadOutput,
}
