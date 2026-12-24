import { type PackedRows, type RowLists, putTogether } from "rove-bridge/packed-rows"
import type { TasksPayload } from "rove-bridge/protocol"
import { applyTasksPatch, isTasksPatch } from "rove-bridge/tasks-patch"
import type { BridgeClient } from "../bridge.ts"
import { decode } from "../terminal/term-wire.ts"
import { unpack } from "./open/files.ts"
import type { RowsOp } from "./rows.ts"

const MOST_BYTES = 64 * 1024 * 1024
let unpacks = typeof DecompressionStream === "function"

export async function unpackRows<T extends RowLists>({ packed, ...rest }: PackedRows): Promise<T> {
  if (packed.size > MOST_BYTES) throw new Error("larger than a session list can be")
  const bytes = await unpack(decode(packed.gz), packed.size)
  return { ...rest, ...putTogether(JSON.parse(new TextDecoder().decode(bytes)), packed.words) } as unknown as T
}

function caughtUp<T extends Partial<TasksPayload>>(reply: T, pushed: readonly unknown[]): T {
  let now = reply
  for (const push of pushed) {
    if (isTasksPatch(push)) {
      if (now.tasks && push.from === now.rev) now = applyTasksPatch(now as T & TasksPayload, push) as unknown as T
    } else if (((push as TasksPayload).rev ?? 0) > (now.rev ?? 0)) now = push as T
  }
  return now
}

export async function askRows<T extends RowLists>(
  client: Pick<BridgeClient, "request" | "on">,
  op: RowsOp,
  args: Readonly<Record<string, unknown>> = {},
): Promise<T> {
  if (!unpacks) return client.request<T>(op, args)
  const pushed: unknown[] = []
  const live = op === "tasks.subscribe"
  const offs = live ? ["tasks", "tasks.patch"].map((event) => client.on(event, (data) => pushed.push(data))) : []
  try {
    const reply = await client.request<T | PackedRows>(op, { ...args, packed: true })
    if (!("packed" in reply)) return live ? caughtUp(reply as T, pushed) : (reply as T)
    const rows = await unpackRows<T>(reply).catch(() => null)
    if (rows) return live ? caughtUp(rows, pushed) : rows
    unpacks = false
    return client.request<T>(op, args)
  } finally {
    for (const off of offs) off()
  }
}
