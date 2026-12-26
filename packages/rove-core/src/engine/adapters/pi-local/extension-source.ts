import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { ROVE_HOOK_VERSION } from "../../hooks/json-hooks.ts"

export interface ExtensionSourceOptions {
  readonly vendor: VendorId
  readonly invocation: readonly string[]
  readonly toolEvents?: boolean
}

export function renderPiExtensionSource(opts: ExtensionSourceOptions): string {
  const { vendor, invocation, toolEvents = false } = opts
  const tool = toolEvents ? TOOL_SECTION : ""
  return `/**
 * Rove activity hook — GENERATED, installed and rewritten by Rove on every
 * launch (${vendor}). Local edits are overwritten; to stop reporting, delete
 * this file or turn Rove's global hooks off.
 *
 * ROVE_HOOK_VERSION=${ROVE_HOOK_VERSION}
 *
 * It subscribes to ${vendor}'s session/agent lifecycle and shells out to
 * \`${invocation.join(" ")} hook <verb> --engine ${vendor}\`. The version line
 * above is how Rove reads back which shape installed this file: unlike the
 * settings-file engines, whose version rides the persisted hook command, this
 * module builds its argv at runtime, so nothing else in the bytes would say.
 * Best-effort by
 * construction: every report is fire-and-forget (except the final one, which
 * is awaited so it survives process exit) and every failure is swallowed —
 * a badge must never break a turn.
 */

const ENGINE = ${JSON.stringify(vendor)}
const INVOCATION = ${JSON.stringify(invocation)}
const HOOK_VERSION = ${JSON.stringify(String(ROVE_HOOK_VERSION))}

/** Normalize an untrusted field: the CLI's payload types are wider than ours. */
function text(value) {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function field(value, key) {
  if (!value || typeof value !== "object") return undefined
  return value[key]
}

/** Session identity + cwd, read off the hook context (absent fields omitted). */
function context(ctx) {
  if (ctx?.agent?.kind === "sub") return
  const out = {}
  const sm = field(ctx, "sessionManager")
  try {
    if (sm?.getHeader?.()?.forkTrigger === "task") return
  } catch {}
  try {
    const id = text(field(sm, "getSessionId") && sm.getSessionId())
    if (id) out.session_id = id
    const file = text(field(sm, "getSessionFile") && sm.getSessionFile())
    if (file) out.transcript_path = file
  } catch {
    /* a context that cannot answer is simply unidentified */
  }
  const cwd = text(field(ctx, "cwd"))
  if (cwd) out.cwd = cwd
  return out
}

function emit(pi, verb, ctx, extra, wait) {
  try {
    const session = context(ctx)
    if (!session) return
    const payload = Object.assign(session, extra)
    const args = INVOCATION.slice(1).concat([
      "hook",
      verb,
      "--engine",
      ENGINE,
      "--hook-version",
      HOOK_VERSION,
      "--payload",
      JSON.stringify(payload),
    ])
    const run = pi.exec(INVOCATION[0], args)
    // Every spawn is fire-and-forget EXCEPT the final session-end, which is
    // returned so the hook runner awaits it before the process exits. The
    // rejection is handled either way: a failed hook must not surface as an
    // engine error.
    if (run && typeof run.catch === "function") run.catch(() => {})
    return wait ? run : undefined
  } catch {
    /* never let observability break the engine */
  }
}

export default function (pi) {
  const { ROVE_TASK_ID, ROVE_TAB_ID, ROVE_PI_OWNER } = process.env
  if (ROVE_TASK_ID && ROVE_TAB_ID) {
    const tab = ROVE_TASK_ID + "/" + ROVE_TAB_ID + "/"
    const owner = tab + process.pid
    if (ROVE_PI_OWNER?.startsWith(tab) && ROVE_PI_OWNER !== owner) return
    process.env.ROVE_PI_OWNER = owner
  }
  pi.on("session_start", (_event, ctx) => emit(pi, "session-start", ctx))
  pi.on("turn_start", (_event, ctx) => emit(pi, "turn-start", ctx))
  pi.on("agent_end", (event, ctx) => {
    // A continuation is already scheduled (auto-retry, queued follow-up), so
    // this is not the end of the user's turn — reporting completion here would
    // light the "done" lamp and immediately clear it.
    if (field(event, "willContinue") === true) return
    emit(pi, "turn-complete", ctx)
  })
  pi.on("message_end", (event, ctx) => {
    const message = field(event, "message")
    if (field(message, "role") !== "assistant") return
    const stopReason = field(message, "stopReason")
    // The provider call itself failed, or the user interrupted it. Both are
    // turn EDGES the completion path cannot see (no agent_end follows a
    // failed request on pi, and an abort reports through the message).
    if (stopReason === "error") {
      emit(pi, "turn-failed", ctx, { error_message: field(message, "errorMessage") })
    } else if (stopReason === "aborted") {
      emit(pi, "turn-interrupted", ctx)
    }
  })
  pi.on("auto_retry_end", (event, ctx) => {
    if (field(event, "success") === false) {
      emit(pi, "turn-failed", ctx, { error_message: field(event, "finalError") })
    }
  })
  // Not gated on the tool family below: the question tool blocks on a human
  // exactly like an approval prompt does (omp's own title goes to \`π !\`), and
  // this spawns only for that one tool, so it costs nothing per ordinary call.
  pi.on("tool_call", (event, ctx) => {
    if (field(event, "toolName") === "ask") emit(pi, "awaiting-input", ctx, { waiting: "input" })
  })
  pi.on("tool_approval_requested", (_event, ctx) => emit(pi, "awaiting-input", ctx, { waiting: "permission" }))
  pi.on("tool_approval_resolved", (_event, ctx) => {
    // Approved or denied, the engine resumes the same turn — which is the
    // "running" state Rove's reducer reads out of turn-start.
    emit(pi, "turn-start", ctx)
  })
  pi.on("session_before_compact", (_event, ctx) => emit(pi, "pre-compact", ctx))
  pi.on("session_compact", (_event, ctx) => emit(pi, "post-compact", ctx))
  pi.on("session_shutdown", (_event, ctx) => emit(pi, "session-end", ctx, undefined, true))
${tool}}
`
}

const TOOL_SECTION = `  pi.on("tool_call", (event, ctx) =>
    emit(pi, "tool-pre", ctx, { tool_name: field(event, "toolName") }),
  )
  pi.on("tool_result", (event, ctx) =>
    emit(pi, field(event, "isError") === true ? "tool-failed" : "tool-post", ctx, {
      tool_name: field(event, "toolName"),
    }),
  )
`
