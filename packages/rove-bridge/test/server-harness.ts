import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { TaskFeed } from "../src/feeds/feed.ts"
import type { PtyHostClient } from "../src/feeds/terminal.ts"
import type { RoveOps } from "../src/rove-ops.ts"
import type { TasksPayload } from "../src/transport/protocol.ts"
import { type BridgeDeps, startBridgeServer } from "../src/transport/server.ts"

export const TOKEN = "t".repeat(43)
export const AUTH = { Authorization: `Bearer ${TOKEN}` }

export class FakePty implements PtyHostClient {
  readonly calls: Array<[string, unknown]> = []
  hostDown = false
  enterFails = false
  peeked = "frozen"
  sessions: Array<{ key: string; alive: boolean; restored?: boolean; pid?: number }> = [
    { key: "T1::tab-1", alive: true },
    { key: "T1::tab-2", alive: false, restored: true },
  ]
  readonly closed = Promise.withResolvers<void>()
  private readonly handlers = new Map<string, (frame: { payload: unknown }) => void>()
  async request<T>(name: string, payload?: unknown): Promise<T> {
    this.calls.push([name, payload])
    if (this.hostDown && name !== "pty.peek")
      throw Object.assign(new Error("connect ENOENT /tmp/pty.sock"), { code: "ENOENT" })
    if (this.enterFails && name === "pty.write" && (payload as { data: string }).data.endsWith("\r"))
      throw Object.assign(new Error("pty write failed"), { name: "PtyWriteFailed" })
    const reply: Record<string, unknown> = {
      "pty.write": { written: true },
      "pty.list": { sessions: this.sessions },
      "pty.open": { replay: Buffer.from("hello").toString("base64"), alive: true, cols: 80, rows: 24 },
      "pty.peek": { alive: true, data: Buffer.from(this.peeked).toString("base64") },
    }
    return (reply[name] ?? {}) as T
  }
  on(name: string, handler: (frame: { payload: unknown }) => void): () => void {
    this.handlers.set(name, handler)
    return () => this.handlers.delete(name)
  }
  emit(name: string, payload: unknown): void {
    this.handlers.get(name)?.({ payload })
  }
  close(): void {
    this.closed.resolve()
  }
}

export const ROWS: TasksPayload = { tasks: [], attention: [], gates: [] }

export function fakeOps(): RoveOps {
  const reject = async (): Promise<never> => {
    throw new Error("not used")
  }
  return {
    tasks: async () => ROWS,
    engines: async () => [],
    repos: async () => [],
    createTask: reject,
    deleteTask: reject,
    landTask: reject,
    tabs: async () => [],
    paneReader: async () => "none",
    newTab: reject,
    closeTab: reject,
    reviveTab: reject,
    worktreeOf: async () => "/tmp/wt",
    viewedSession: () => null,
    diffFiles: reject,
    diffFile: reject,
    diffRefs: reject,
    dismissAttention: reject,
  }
}

export interface Harness {
  url: string
  pty: FakePty
  setRows: (rows: TasksPayload) => void
  feed: TaskFeed
}

const servers: Array<{ stop: (force?: boolean) => void }> = []
export function stopServers(): void {
  for (const s of servers.splice(0)) s.stop(true)
}

export function start(extra: Partial<BridgeDeps> = {}): Harness {
  let rows = ROWS
  const pty = new FakePty()
  const feed = new TaskFeed(async () => rows)
  const deps: BridgeDeps = {
    token: TOKEN,
    ops: { ...fakeOps(), tasks: async () => rows },
    feed,
    openPty: () => pty,
    roveVersion: "test",
    log: () => {},
    api: {
      verb: async () => {
        throw new Error("no verbs in this harness")
      },
      rpc: async () => {
        throw new Error("no RPCs in this harness")
      },
      localTask: (id) => ({ id, vendor: "codex" }) as SerializedTask,
    },
    areaOps: {},
    ...extra,
  }
  const server = startBridgeServer(deps, { hostname: "127.0.0.1", port: 0 })
  servers.push(server)
  return {
    url: `ws://127.0.0.1:${server.port}/`,
    pty,
    feed,
    setRows: (r) => {
      rows = r
    },
  }
}

export async function connect(url: string, headers?: Record<string, string>) {
  const options = (headers ? { headers } : undefined) as unknown as string[] | undefined
  const ws = new WebSocket(url, options)
  const pushes: Array<{ event: string; data: unknown }> = []
  const waiting = new Map<number, (frame: unknown) => void>()
  let next = 0
  ws.onmessage = (e) => {
    const frame = JSON.parse(String(e.data))
    if (frame.event) pushes.push(frame)
    else waiting.get(frame.id)?.(frame)
  }
  const opened = Promise.withResolvers<void>()
  ws.onopen = () => opened.resolve()
  ws.onerror = () => opened.reject(new Error("socket error"))
  await opened.promise
  const call = (op: string, args: Record<string, unknown> = {}) => {
    const id = ++next
    const reply = Promise.withResolvers<{ ok: boolean; result?: unknown; error?: { code: string } }>()
    waiting.set(id, reply.resolve as (frame: unknown) => void)
    ws.send(JSON.stringify({ id, op, args }))
    return reply.promise
  }
  return { ws, call, pushes }
}

export async function upgradeStatus(url: string, headers: Record<string, string> = {}): Promise<number> {
  const res = await fetch(url.replace("ws://", "http://"), {
    headers: {
      Upgrade: "websocket",
      Connection: "Upgrade",
      "Sec-WebSocket-Version": "13",
      "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
      ...headers,
    },
  })
  return res.status
}
