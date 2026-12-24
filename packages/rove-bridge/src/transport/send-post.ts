import { admit } from "../auth/admit.ts"
import { AREA_OPS } from "../ops/index.ts"
import { BridgeError } from "./protocol.ts"
import type { BridgeDeps, Conn } from "./server-types.ts"

const KEEP_MS = 10 * 60_000
const runs = new Map<string, { readonly at: number; readonly result: Promise<unknown> }>()

export function sendOnce(args: Record<string, unknown>, run: () => Promise<unknown>): Promise<unknown> {
  const key = typeof args.once === "string" && args.once !== "" ? args.once : null
  if (key === null) return run()
  const now = Date.now()
  for (const [k, v] of runs) if (now - v.at > KEEP_MS) runs.delete(k)
  const seen = runs.get(key)
  if (seen) return seen.result
  const result = run()
  runs.set(key, { at: now, result })
  result.catch(() => runs.delete(key))
  return result
}

export function runTabSend(
  deps: BridgeDeps,
  args: Record<string, unknown>,
  streams?: Conn["streamOwner"],
): Promise<unknown> {
  const spec = (deps.areaOps ?? AREA_OPS)["tab.send"]
  if (!spec) throw new BridgeError("UNKNOWN_OP", "unknown op: tab.send")
  return sendOnce(args, async () => {
    const result = await spec.run(args, { api: deps.api, progress: () => {}, streams })
    if (typeof args.taskId === "string") deps.transcripts?.poke(args.taskId)
    return result
  })
}

export async function sendPost(
  req: Request,
  at: { readonly local: boolean; readonly from: string; readonly log: (line: string) => void },
  deps: BridgeDeps,
): Promise<Response> {
  const who = admit(req, at, deps)
  if (who instanceof Response) return who
  const headers = { "Cache-Control": "no-store" }
  try {
    const args = (await req.json()) as Record<string, unknown>
    if (!args || typeof args !== "object" || typeof args.once !== "string") throw new BridgeError("BAD_ARGS", "once")
    return Response.json({ ok: true, result: await runTabSend(deps, args) }, { headers })
  } catch (err) {
    const code = err instanceof BridgeError ? err.code : "INTERNAL"
    const detail = err instanceof BridgeError ? err.detail : undefined
    return Response.json(
      { ok: false, error: { ...detail, code, message: err instanceof Error ? err.message : String(err) } },
      { status: 400, headers },
    )
  }
}
