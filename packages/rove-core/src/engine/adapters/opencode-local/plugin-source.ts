import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { ROVE_HOOK_VERSION } from "../../hooks/json-hooks.ts"

export interface OpencodePluginSourceOptions {
  readonly vendor: VendorId
  readonly invocation: readonly string[]
  readonly module?: "named" | "definition"
}

export function renderOpencodePluginSource(opts: OpencodePluginSourceOptions): string {
  const { vendor, invocation } = opts
  const definition = opts.module === "definition"
  return `/**
 * Rove activity hook — GENERATED, installed and rewritten by Rove on every
 * launch (${vendor}). Local edits are overwritten; to stop reporting, delete
 * this file or turn Rove's global hooks off. Add your own plugins beside it.
 *
 * ROVE_HOOK_VERSION=${ROVE_HOOK_VERSION}
 *
 * It subscribes to ${vendor}'s session lifecycle and shells out to
 * \`${invocation.join(" ")} hook <verb> --engine ${vendor}\`. Best-effort by
 * construction: every report is fire-and-forget and every failure is
 * swallowed — a badge must never break a turn.
 */

import { spawn } from "node:child_process"

const ENGINE = ${JSON.stringify(vendor)}
const INVOCATION = ${JSON.stringify(invocation)}
const HOOK_VERSION = ${JSON.stringify(String(ROVE_HOOK_VERSION))}

/** A running turn, by whichever name this build of the CLI reports. */
const WORKING_STATUS = new Set(["active", "busy", "pending", "retry", "running", "streaming", "working"])

function text(value) {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

/**
 * Sub-agent sessions. Their lifecycle edges must not replace the pane's root
 * session id, and their completions must not light the "turn done" lamp while
 * the user's own turn is still running.
 */
const childSessions = new Set()

/** A child session's events that still say something about the ROOT turn:
 *  a nested agent blocked on a human blocks the whole task. */
const CHILD_VERBS = new Map([
  ["permission.asked", "awaiting-input"],
  ["question.asked", "awaiting-input"],
  ["permission.replied", "turn-start"],
  ["question.replied", "turn-start"],
  ["question.rejected", "turn-start"],
  ["form.created", "awaiting-input"],
  ["form.replied", "turn-start"],
  ["form.cancelled", "turn-start"],
])

function emit(cwd, verb, sessionID, extra) {
  try {
    const payload = Object.assign({}, extra)
    if (cwd) payload.cwd = cwd
    if (sessionID) payload.session_id = sessionID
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
    const child = spawn(INVOCATION[0], args, { stdio: "ignore", detached: false })
    child.on("error", () => {})
  } catch {
    /* never let observability break the engine */
  }
}

${definition ? "" : "export "}const RoveAgentState = async (input) => {
  const cwd = text(input && input.directory) || text(input && input.worktree)

  return {
    "chat.message": async ({ sessionID }) => {
      if (sessionID && childSessions.has(sessionID)) return
      emit(cwd, "turn-start", sessionID)
    },
    event: async ({ event }) => {
      const type = event && event.type
      const properties = (event && event.properties) || {}
      const info = properties.info
      // session.created carries the new Session as \`info\`, not a \`sessionID\`.
      const sessionID = text(properties.sessionID) || (type === "session.created" ? text(info && info.id) : undefined)

      if (info && info.id && info.parentID) childSessions.add(info.id)
      if (sessionID && childSessions.has(sessionID)) {
        const verb = CHILD_VERBS.get(type)
        // No session id: a sub-agent's identity must never become the pane's.
        if (verb) emit(cwd, verb, undefined)
        return
      }

      switch (type) {
        case "session.created":
          if (sessionID) emit(cwd, "session-start", sessionID)
          break
        case "session.status": {
          const status = properties.status
          const kind = typeof status === "string" ? status : status && status.type
          const lowered = typeof kind === "string" ? kind.toLowerCase() : undefined
          if (lowered === "idle") emit(cwd, "turn-complete", sessionID)
          else if (lowered && WORKING_STATUS.has(lowered)) emit(cwd, "turn-start", sessionID)
          break
        }
        case "permission.replied":
        case "question.replied":
        case "question.rejected":
          emit(cwd, "turn-start", sessionID)
          break
        case "permission.asked":
          emit(cwd, "awaiting-input", sessionID, { waiting: "permission" })
          break
        case "question.asked":
          emit(cwd, "awaiting-input", sessionID, { waiting: "input" })
          break
        case "session.error":
          emit(cwd, "turn-failed", sessionID, { error_message: text(properties.error?.data?.message) || text(properties.error?.name) })
          break
        case "session.idle":
          emit(cwd, "turn-complete", sessionID)
          break
        case "session.compacted":
          emit(cwd, "post-compact", sessionID)
          break
        default:
          break
      }
    },
  }
}
${definition ? V2_SETUP : ""}`
}

const V2_SETUP = `
/**
 * opencode 2.x reads \`setup\` from the default export; 1.3.4+ reads \`server\`. One background
 * server hosts every directory and each directory's instance sees every event, so an instance
 * reports only sessions it can place in its own directory (execution events carry no location).
 */
function v2Verb(type, data) {
  switch (type) {
    case "session.created":
      return data.parentID ? undefined : ["session-start"]
    case "session.execution.started":
    case "permission.replied":
    case "form.replied":
    case "form.cancelled":
      return ["turn-start"]
    case "session.execution.succeeded":
    case "session.execution.interrupted":
      return ["turn-complete"]
    case "session.execution.failed":
      return ["turn-failed", { error_message: text(data.error && data.error.message) || text(data.error && data.error.type) }]
    case "permission.asked":
      return ["awaiting-input", { waiting: "permission" }]
    case "form.created":
      return ["awaiting-input", { waiting: "input" }]
    case "session.compaction.ended":
      return ["post-compact"]
    default:
      return undefined
  }
}

function setup(ctx) {
  const cwd = text(ctx && ctx.location && ctx.location.directory)
  if (!cwd || !ctx.event || typeof ctx.event.subscribe !== "function") return
  const sessionDirs = new Map()
  const onEvent = (event) => {
    const type = event && event.type
    const data = (event && event.data) || {}
    const sessionID = text(data.sessionID) || text(data.form && data.form.sessionID)
    if (!sessionID) return
    const located = text(event.location && event.location.directory)
    if (located) sessionDirs.set(sessionID, located)
    if (type === "session.created" && data.parentID) childSessions.add(sessionID)
    if ((located || sessionDirs.get(sessionID)) !== cwd) return
    if (childSessions.has(sessionID)) {
      const verb = CHILD_VERBS.get(type)
      if (verb) emit(cwd, verb, undefined)
      return
    }
    const hit = v2Verb(type, data)
    if (hit) emit(cwd, hit[0], sessionID, hit[1])
  }
  const controller = new AbortController()
  void (async () => {
    while (!controller.signal.aborted) {
      try {
        for await (const event of ctx.event.subscribe({ signal: controller.signal })) onEvent(event)
      } catch {}
      if (!controller.signal.aborted) await new Promise((resolve) => setTimeout(resolve, 5000))
    }
  })()
  return () => controller.abort()
}

export default { id: "rove-agent-state", server: RoveAgentState, setup }
`
