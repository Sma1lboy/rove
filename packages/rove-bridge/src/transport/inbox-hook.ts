import type { BridgeApi } from "../ops/types.ts"
import { readCapped } from "./read-capped.ts"

const PATH = /^\/hooks\/inbox\/([A-Za-z0-9_-]{43})\/?$/
const MAX_BODY_BYTES = 1024 * 1024
const HEADER_MAX = 256
const HEADERS = {
  contentType: "content-type",
  event: "x-github-event",
  delivery: "x-github-delivery",
  signature: "x-hub-signature-256",
} as const
const TEXT: Readonly<Record<number, string>> = {
  200: "ok",
  202: "accepted",
  400: "bad request",
  401: "refused",
  404: "not found",
  409: "not now; retry later",
  413: "too large",
  415: "send application/json",
  429: "slow down",
}

export async function deliverHook(
  api: Pick<BridgeApi, "rpc">,
  key: string,
  headers: Readonly<Record<string, string>>,
  body: string,
  log: (line: string) => void,
): Promise<number> {
  try {
    const res = await api.rpc<{ status: number; reason: string }>("inbox.hook", { key, headers, body })
    if (res.status >= 400) log(`[rove-bridge] webhook: ${res.status} ${res.reason}`)
    return res.status
  } catch (err) {
    log(`[rove-bridge] webhook: daemon unavailable (${err instanceof Error ? err.name : "error"})`)
    return 503
  }
}

const answer = (status: number) => new Response(`${TEXT[status] ?? "try again later"}\n`, { status })

export async function inboxHook(api: BridgeApi, req: Request, log: (line: string) => void): Promise<Response | null> {
  const match = PATH.exec(new URL(req.url).pathname)
  if (!match) return null
  if (req.method !== "POST") return new Response("POST only\n", { status: 405, headers: { allow: "POST" } })
  const headers: Record<string, string> = {}
  for (const [name, header] of Object.entries(HEADERS)) {
    const value = req.headers.get(header)
    if (value === null) continue
    if (value.length > HEADER_MAX) return answer(400)
    headers[name] = value
  }
  const body = await readCapped(req, MAX_BODY_BYTES)
  if (!body) return answer(413)
  return answer(await deliverHook(api, match[1] as string, headers, body.toString("base64"), log))
}
