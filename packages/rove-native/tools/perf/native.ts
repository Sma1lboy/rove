import { type ChildProcess, spawn } from "node:child_process"
import { createWriteStream } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { type Socket, connect } from "node:net"
import { join } from "node:path"

export interface Bounds {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface TreeNode {
  readonly id: string
  readonly parent?: string
  readonly role: string
  readonly key?: string | number | boolean
  readonly label?: string
  readonly value?: string
  readonly description?: string
  readonly bounds?: Bounds
  readonly states?: string[]
}

export type InputEvent = Record<string, unknown> & { readonly type: string }

type Pending = { done: (value: unknown) => void; fail: (err: Error) => void }

const pause = (ms: number) => Bun.sleep(ms)

export interface NativeStartOptions {
  bin: string
  url: string
  locale: string
  home: string
  socket: string
  size: { width: number; height: number }
  log: string
  frameStats?: boolean
}

export class NativeApp {
  private static border = { width: 0, height: 0 }
  private next = 1
  private buffer = ""
  private readonly waiting = new Map<number, Pending>()

  private constructor(
    private readonly proc: ChildProcess,
    private readonly socket: Socket,
    readonly logPath: string,
  ) {
    socket.on("data", (chunk) => {
      this.buffer += chunk.toString()
      for (let end = this.buffer.indexOf("\n"); end >= 0; end = this.buffer.indexOf("\n")) {
        const answer = JSON.parse(this.buffer.slice(0, end)) as { id: number; result?: unknown; error?: { code: string; message: string } }
        this.buffer = this.buffer.slice(end + 1)
        const slot = this.waiting.get(answer.id)
        this.waiting.delete(answer.id)
        if (answer.error) slot?.fail(new Error(`native ${answer.error.code}: ${answer.error.message}`))
        else slot?.done(answer.result)
      }
    })
    const lost = () => {
      for (const slot of this.waiting.values()) slot.fail(new Error("native automation socket closed"))
      this.waiting.clear()
    }
    socket.on("close", lost)
    socket.on("error", lost)
  }

  get pid(): number {
    return this.proc.pid ?? 0
  }

  static async start(opts: NativeStartOptions): Promise<NativeApp> {
    let frame = { width: opts.size.width + NativeApp.border.width, height: opts.size.height + NativeApp.border.height }
    let last = { width: 0, height: 0 }
    for (let attempt = 0; attempt < 3; attempt++) {
      const app = await NativeApp.launch(opts, frame)
      const { windows } = (await app.call("windows")) as { windows: { contentBounds: Bounds }[] }
      const got = windows[0]?.contentBounds
      if (got?.width === opts.size.width && got.height === opts.size.height) return app
      await app.stop()
      if (!got) throw new Error("native opened no window")
      last = { width: got.width, height: got.height }
      frame = { width: frame.width + opts.size.width - got.width, height: frame.height + opts.size.height - got.height }
      NativeApp.border = { width: frame.width - opts.size.width, height: frame.height - opts.size.height }
    }
    throw new Error(`native window never reached ${opts.size.width}x${opts.size.height} (last ${last.width}x${last.height})`)
  }

  private static async launch(opts: NativeStartOptions, frame: { width: number; height: number }): Promise<NativeApp> {
    const data = join(opts.home, "Library", "Application Support", "rove-native")
    await mkdir(data, { recursive: true })
    await writeFile(join(data, "window-state.json"), JSON.stringify({ "rove-native-main": { x: 60, y: 60, ...frame } }))
    const proc = spawn(opts.bin, [], {
      env: {
        PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
        HOME: opts.home,
        TMPDIR: process.env.TMPDIR ?? "/tmp",
        LANG: "en_US.UTF-8",
        ROVE_NATIVE_URL: opts.url,
        ROVE_NATIVE_LOCALE: opts.locale,
        ROVE_NATIVE_NO_FOCUS: "1",
        ROVE_NATIVE_UI_STATE: join(opts.home, `layout-${Date.now()}.json`),
        MYGO_AUTOMATION: opts.socket,
        ...(opts.frameStats ? { MYGO_FRAME_STATS: "all" } : {}),
      },
      stdio: ["ignore", "pipe", "pipe"],
    })
    const log = createWriteStream(opts.log, { flags: "a" })
    proc.stdout?.pipe(log)
    proc.stderr?.pipe(log)
    for (let i = 0; i < 150; i++) {
      if (proc.exitCode !== null) throw new Error(`native exited with ${proc.exitCode}; see ${opts.log}`)
      const socket = await new Promise<Socket | null>((resolve) => {
        const s = connect(opts.socket)
        s.once("connect", () => resolve(s))
        s.once("error", () => resolve(null))
      })
      if (socket) {
        const app = new NativeApp(proc, socket, opts.log)
        for (let j = 0; j < 100; j++) {
          if (((await app.call("windows")) as { windows: unknown[] }).windows.length > 0) return app
          await pause(50)
        }
        await app.stop()
        throw new Error("native opened no window")
      }
      await pause(50)
    }
    proc.kill("SIGKILL")
    throw new Error("native automation socket never opened")
  }

  call(method: string, params: Record<string, unknown> = {}, timeoutMs = 20_000): Promise<unknown> {
    const id = this.next++
    const { promise, resolve, reject } = Promise.withResolvers<unknown>()
    const timer = setTimeout(() => {
      this.waiting.delete(id)
      reject(new Error(`native ${method} did not answer in ${timeoutMs}ms`))
    }, timeoutMs)
    this.waiting.set(id, {
      done: (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      fail: (e) => {
        clearTimeout(timer)
        reject(e)
      },
    })
    this.socket.write(`${JSON.stringify({ id, method, params })}\n`)
    return promise
  }

  async settle(): Promise<void> {
    await this.call("idle", { timeout: 1500 }).catch((err: unknown) => {
      if (!String(err).includes("timeout")) throw err
    })
  }

  async tree(): Promise<TreeNode[]> {
    return ((await this.call("tree")) as { nodes: TreeNode[] }).nodes
  }

  async find(test: (node: TreeNode) => boolean, what: string, timeoutMs = 15_000): Promise<TreeNode> {
    const deadline = performance.now() + timeoutMs
    while (performance.now() < deadline) {
      const hit = (await this.tree()).find(test)
      if (hit) return hit
      await pause(50)
    }
    throw new Error(`native: not found: ${what}`)
  }

  async has(test: (node: TreeNode) => boolean): Promise<boolean> {
    return (await this.tree()).some(test)
  }

  async press(key: string): Promise<void> {
    await this.find((node) => node.key === key, key)
    await this.call("act", { key, action: "press" })
    await this.settle()
  }

  async pressKeyNoSettle(key: string): Promise<void> {
    await this.call("act", { key, action: "press" })
  }

  async focus(key: string): Promise<void> {
    await this.call("act", { key, action: "focus" })
  }

  async input(...events: InputEvent[]): Promise<void> {
    await this.call("input", { events })
  }

  async inputNoSettle(...events: InputEvent[]): Promise<void> {
    await this.call("input", { events })
  }

  async capture(): Promise<Buffer> {
    return Buffer.from(((await this.call("capture")) as { png: string }).png, "base64")
  }

  async stop(): Promise<void> {
    if (this.proc.exitCode !== null || this.proc.signalCode !== null) return
    const { promise: gone, resolve } = Promise.withResolvers<void>()
    this.proc.once("exit", () => resolve())
    this.proc.kill("SIGTERM")
    const timer = setTimeout(() => {
      if (this.proc.exitCode === null) this.proc.kill("SIGKILL")
    }, 4000)
    await gone
    clearTimeout(timer)
    this.socket.destroy()
  }
}
