import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { ROVE_HOOK_VERSION } from "../../hooks/json-hooks.ts"

export interface AmpPluginSourceOptions {
  readonly vendor: VendorId
  readonly invocation: readonly string[]
}

export function renderAmpPluginSource(opts: AmpPluginSourceOptions): string {
  const { vendor, invocation } = opts
  return `/**
 * Rove activity hook — GENERATED, installed and rewritten by Rove on every
 * launch (${vendor}). Local edits are overwritten; to stop reporting, delete
 * this file or turn Rove's global hooks off. Add your own plugins beside it.
 *
 * ROVE_HOOK_VERSION=${ROVE_HOOK_VERSION}
 *
 * It subscribes to Amp's thread lifecycle and shells out to
 * \`${invocation.join(" ")} hook <verb> --engine ${vendor}\`. Best-effort by
 * construction: every report is fire-and-forget and every failure is
 * swallowed — a badge must never break a turn.
 */

import { spawn } from "node:child_process"

export const description = "Reports Amp thread and turn state to Rove"

const ENGINE = ${JSON.stringify(vendor)}
const INVOCATION = ${JSON.stringify(invocation)}
const HOOK_VERSION = ${JSON.stringify(String(ROVE_HOOK_VERSION))}

function emit(verb, event, extra) {
  try {
    const payload = Object.assign({ cwd: process.cwd() }, extra)
    const threadId = event && event.thread && event.thread.id
    if (typeof threadId === "string" && threadId) payload.session_id = threadId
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

export default function (amp) {
  amp.on("session.start", (event) => emit("session-start", event))
  amp.on("agent.start", (event) => {
    emit("turn-start", event)
  })
  amp.on("agent.end", (event) => {
    const status = event && event.status
    emit(status === "error" ? "turn-failed" : status === "cancelled" ? "turn-interrupted" : "turn-complete", event)
  })
}
`
}
