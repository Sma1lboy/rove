/**
 * One event → one JSONL line in $ROVE_MOD_STATE_DIR/events.jsonl.
 *
 * In-repo the SDK import resolves through the workspace root's node_modules;
 * an out-of-tree copy needs `bun add @sma1lboy/rove-mod-sdk` first.
 */
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import { modContext, modEvent } from "@sma1lboy/rove-mod-sdk"

const ctx = modContext()
const ev = modEvent()
if (ev) {
  appendFileSync(
    join(ctx.stateDir, "events.jsonl"),
    `${JSON.stringify({ event: ev.event, taskId: ev.taskId, detail: ev.detail, at: ev.at })}\n`,
  )
  console.log(`hello-events: ${ev.event}${ev.taskId ? ` (task ${ev.taskId})` : ""}`)
}
