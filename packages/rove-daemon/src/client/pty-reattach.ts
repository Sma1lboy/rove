import type { PtyOpenResult } from "../daemon/contracts/protocol.ts"
import type { PtySessionInfo } from "../daemon/pty/pty-observability.ts"

const RETRY_DELAYS_MS = [50, 100, 200, 400, 800, 1000]
const WINDOW_MS = 3000

interface PtyRequester {
  request<T = unknown>(name: "pty.list" | "pty.open", payload?: unknown): Promise<T>
}

export interface PtyReattachOptions<C extends PtyRequester> {
  readonly connect: () => Promise<C>
  readonly key: string
  readonly pid: number
  readonly open: () => Record<string, unknown>
  readonly cancelled: () => boolean
}

export async function reattachPtySession<C extends PtyRequester>(
  opts: PtyReattachOptions<C>,
): Promise<{ client: C; res: PtyOpenResult } | null> {
  const deadline = Date.now() + WINDOW_MS
  let expired = false
  const stop = (): boolean => expired || opts.cancelled()

  const attempt = async () => {
    const client = await opts.connect()
    const { sessions } = await client.request<{ sessions: readonly PtySessionInfo[] }>("pty.list")
    const session = sessions.find((s) => s.key === opts.key)
    if (!session) return "retry"
    if (!session.alive || session.pid !== opts.pid || stop()) return null
    const res = await client.request<PtyOpenResult>("pty.open", opts.open())
    return res.pid === opts.pid && !res.created ? { client, res } : null
  }

  for (const delay of RETRY_DELAYS_MS) {
    await new Promise((resolve) => setTimeout(resolve, delay))
    const left = deadline - Date.now()
    if (left <= 0 || stop()) break
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<"retry">((resolve) => {
      timer = setTimeout(() => {
        expired = true
        resolve("retry")
      }, left)
    })
    const result = await Promise.race([attempt().catch(() => "retry" as const), timeout])
    clearTimeout(timer)
    if (result !== "retry") return result
  }
  return null
}
