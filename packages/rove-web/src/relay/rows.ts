import type { RowLists } from "rove-bridge/packed-rows"
import type { BridgeClient } from "../bridge.ts"
import { relayed } from "./relay-transport.ts"

export type RowsOp = "tasks.subscribe" | "tasks.archived"

export function requestRows<T extends RowLists>(
  client: BridgeClient,
  op: RowsOp,
  args: Readonly<Record<string, unknown>> = {},
): Promise<T> {
  if (!relayed) return client.request<T>(op, args)
  return import("./ask-rows.ts").then(({ askRows }) => askRows<T>(client, op, args))
}
