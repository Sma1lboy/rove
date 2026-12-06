export interface BridgeStreamCallbacks {
  readonly onData: (stream: string, dataBase64: string) => void
  readonly onReset: (stream: string, replayBase64: string) => void
  readonly onExit: (stream: string, code: number | null) => void
  readonly onClose: () => void
}

function extractBridgeAuth(bridgeUrl: string): { wsUrl: string; token: string | null } {
  const parsed = new URL(bridgeUrl)
  const hashParams = new URLSearchParams(parsed.hash.startsWith("#") ? parsed.hash.slice(1) : parsed.hash)
  const token = hashParams.get("token") ?? parsed.searchParams.get("token")
  const scheme = parsed.protocol === "https:" ? "wss:" : "ws:"
  return { wsUrl: `${scheme}//${parsed.host}/ws`, token }
}

export class GhosttyBridgeWs {
  private bridgeUrl: string | null = null
  private ws: WebSocket | null = null
  private open = false
  private connectPromise: Promise<boolean> | null = null
  private nextReqId = 1
  private readonly pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  private disposed = false

  constructor(private readonly callbacks: BridgeStreamCallbacks) {}

  setBridgeUrl(url: string | null): void {
    this.bridgeUrl = url
    if (!url) this.close()
  }

  isOpen(): boolean {
    return this.open && this.ws?.readyState === WebSocket.OPEN
  }

  async ensureConnected(): Promise<boolean> {
    if (this.isOpen()) return true
    if (this.disposed || !this.bridgeUrl) return false
    if (this.connectPromise) return this.connectPromise
    const { wsUrl, token } = extractBridgeAuth(this.bridgeUrl)
    const protocols = token ? ["rove.v1", `rove.bearer.${token}`] : ["rove.v1"]
    this.connectPromise = new Promise<boolean>((resolve) => {
      const ws = new WebSocket(wsUrl, protocols)
      this.ws = ws
      let settled = false
      const done = (ok: boolean) => {
        if (settled) return
        settled = true
        this.connectPromise = null
        resolve(ok)
      }
      ws.onopen = () => {
        this.request("hello", { userAgent: "rove-desktop-ghostty" })
          .then(() => {
            if (this.ws !== ws) return done(false)
            this.open = true
            done(true)
          })
          .catch(() => {
            try {
              ws.close()
            } catch {}
            done(false)
          })
      }
      ws.onmessage = (ev) => this.handleMessage(String(ev.data))
      ws.onclose = () => {
        const lost = this.ws === ws && this.open
        if (this.ws === ws) {
          this.ws = null
          this.open = false
        }
        for (const p of this.pending.values()) p.reject(new Error("NOT_CONNECTED"))
        this.pending.clear()
        done(false)
        if (lost) this.callbacks.onClose()
      }
      ws.onerror = () => done(false)
    })
    return this.connectPromise
  }

  request<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error("NOT_CONNECTED"))
    const id = this.nextReqId++
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject })
      ws.send(JSON.stringify({ id, op, args }))
    })
  }

  close(): void {
    const ws = this.ws
    this.ws = null
    this.open = false
    this.connectPromise = null
    if (ws) {
      try {
        ws.close()
      } catch {}
    }
    for (const p of this.pending.values()) p.reject(new Error("CLOSED"))
    this.pending.clear()
  }

  dispose(): void {
    this.disposed = true
    this.close()
  }

  private handleMessage(raw: string): void {
    let frame: Record<string, unknown>
    try {
      frame = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return
    }
    if (typeof frame.event === "string") {
      const data = frame.data as Record<string, unknown> | undefined
      if (!data || typeof data.stream !== "string") return
      if (frame.event === "term.data" && typeof data.data === "string") {
        this.callbacks.onData(data.stream, data.data)
      } else if (frame.event === "term.reset" && typeof data.replay === "string") {
        this.callbacks.onReset(data.stream, data.replay)
      } else if (frame.event === "term.exit") {
        this.callbacks.onExit(data.stream, typeof data.code === "number" ? data.code : null)
      }
      return
    }
    if (typeof frame.id === "number") {
      const p = this.pending.get(frame.id)
      if (!p) return
      this.pending.delete(frame.id)
      if (frame.ok === true) p.resolve(frame.result)
      else {
        const err = frame.error as { code?: string; message?: string } | undefined
        p.reject(new Error(err?.message ?? err?.code ?? "BRIDGE_ERROR"))
      }
    }
  }
}
