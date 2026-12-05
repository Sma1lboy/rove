import type { BridgeClient } from "./bridge.ts"

type Source = BridgeClient | { readonly client: BridgeClient }

const replies = new WeakMap<BridgeClient, Map<string, unknown>>()
const inflight = new WeakMap<BridgeClient, Map<string, Promise<unknown>>>()

const MAX_REPLIES = 200

const clientOf = (source: Source): BridgeClient => ("client" in source ? source.client : source)
const keyOf = (op: string, params?: Record<string, unknown>): string =>
  params ? `${op} ${JSON.stringify(params)}` : op

export function lastReply<T>(source: Source, op: string, params?: Record<string, unknown>): T | undefined {
  return replies.get(clientOf(source))?.get(keyOf(op, params)) as T | undefined
}

export function remember<T>(source: Source, op: string, params: Record<string, unknown> | undefined, value: T): T {
  const client = clientOf(source)
  const byKey = replies.get(client) ?? new Map<string, unknown>()
  const key = keyOf(op, params)
  byKey.delete(key)
  byKey.set(key, value)
  replies.set(client, byKey)
  for (const oldest of byKey.keys()) {
    if (byKey.size <= MAX_REPLIES) break
    byKey.delete(oldest)
  }
  return value
}

export function requestRemembered<T>(source: Source, op: string, params?: Record<string, unknown>): Promise<T> {
  const client = clientOf(source)
  const key = keyOf(op, params)
  let byKey = inflight.get(client)
  const pending = byKey?.get(key)
  if (pending) return pending as Promise<T>
  if (!byKey) {
    byKey = new Map()
    inflight.set(client, byKey)
  }
  const req = client
    .request<T>(op, params)
    .then((reply) => remember(source, op, params, reply))
    .finally(() => {
      if (byKey.get(key) === req) byKey.delete(key)
    })
  byKey.set(key, req)
  return req
}
