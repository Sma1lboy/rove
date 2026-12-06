import type { Args, BridgeApi, OpTable } from "../src/ops/types.ts"

export type Call = { kind: "verb" | "rpc"; name: string; payload: unknown }

export function fakeApi(replies: Record<string, unknown> = {}): { api: BridgeApi; calls: Call[] } {
  const calls: Call[] = []
  const api: BridgeApi = {
    async verb(name, argv) {
      calls.push({ kind: "verb", name, payload: argv })
      return (replies[name] ?? {}) as never
    },
    async rpc(name, payload) {
      calls.push({ kind: "rpc", name, payload })
      return (replies[name] ?? {}) as never
    },
  }
  return { api, calls }
}

export async function run<T = unknown>(table: OpTable, op: string, args: Args, replies: Record<string, unknown> = {}) {
  const spec = table[op]
  if (!spec) throw new Error(`no op ${op}`)
  const { api, calls } = fakeApi(replies)
  const result = (await spec.run(args, { api })) as T
  return { result, calls }
}
