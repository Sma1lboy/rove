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
export interface Node {
  readonly id: string
  readonly parent?: string
  readonly role: string
  readonly key?: string | number | boolean
  readonly label?: string
  readonly value?: string
  readonly bounds?: Bounds
  readonly states?: string[]
}
export type InputEvent = Record<string, unknown> & { readonly type: string }

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

export class Native {
  private static border = { width: 0, height: 0 }
  private next = 1
  private buffer = ""
  private readonly waiting = new Map<number, { done: (value: unknown) => void; fail: (err: Error) => void }>()

  private constructor(
    private readonly proc: ChildProcess,
    private readonly socket: Socket,
  ) {
    socket.on("data", (chunk) => {
      this.buffer += chunk.toString()
      for (let end = this.buffer.indexOf("\n"); end >= 0; end = this.buffer.indexOf("\n")) {
        const answer = JSON.parse(this.buffer.slice(0, end))
        this.buffer = this.buffer.slice(end + 1)
        const slot = this.waiting.get(answer.id)
        this.waiting.delete(answer.id)
        if (answer.error) slot?.fail(new Error(`native ${answer.error.code}: ${answer.error.message}`))
        else slot?.done(answer.result)
      }
    })
    const lost = () => {
      for (const slot of this.waiting.values()) slot.fail(new Error("the native app closed its automation socket"))
      this.waiting.clear()
    }
    socket.on("close", lost)
    socket.on("error", lost)
  }

  static async start(opts: {
    bin: string
    url: string
    locale: string
    home: string
    socket: string
    size: { width: number; height: number }
    chats: readonly string[]
    log: string
  }): Promise<Native> {
    let frame = { width: opts.size.width + Native.border.width, height: opts.size.height + Native.border.height }
    for (let attempt = 0; attempt < 3; attempt++) {
      const app = await Native.launch(opts, frame)
      const { windows } = (await app.call("windows")) as { windows: { contentBounds: Bounds }[] }
      const got = windows[0]?.contentBounds
      if (got?.width === opts.size.width && got.height === opts.size.height) return app
      await app.stop()
      if (!got) throw new Error("the native app opened no window")
      frame = { width: frame.width + opts.size.width - got.width, height: frame.height + opts.size.height - got.height }
      Native.border = { width: frame.width - opts.size.width, height: frame.height - opts.size.height }
    }
    throw new Error(`the native window never reached ${opts.size.width}x${opts.size.height}; is the screen smaller?`)
  }

  private static async launch(
    opts: Parameters<typeof Native.start>[0],
    frame: { width: number; height: number },
  ): Promise<Native> {
    const data = join(opts.home, "Library", "Application Support", "rove-native")
    await mkdir(data, { recursive: true })
    await writeFile(join(data, "window-state.json"), JSON.stringify({ "rove-native-main": { x: 60, y: 60, ...frame } }))
    const layout = join(opts.home, `layout-${Date.now()}.json`)
    await writeFile(`${layout}.chat.json`, JSON.stringify({ chatModeTasks: opts.chats }))
    const proc = spawn(opts.bin, [], {
      env: {
        PATH: "/usr/bin:/bin",
        HOME: opts.home,
        TMPDIR: process.env.TMPDIR ?? "/tmp",
        LANG: "en_US.UTF-8",
        ROVE_NATIVE_URL: opts.url,
        ROVE_NATIVE_LOCALE: opts.locale,
        ROVE_NATIVE_NO_FOCUS: "1",
        ROVE_NATIVE_UI_STATE: layout,
        MYGO_AUTOMATION: opts.socket,
      },
      stdio: ["ignore", "pipe", "pipe"],
    })
    const log = createWriteStream(opts.log, { flags: "a" })
    proc.stdout!.pipe(log)
    proc.stderr!.pipe(log)
    for (let i = 0; i < 100; i++) {
      if (proc.exitCode !== null) throw new Error(`the native app exited with ${proc.exitCode}; see ${opts.log}`)
      const socket = await new Promise<Socket | null>((done) => {
        const s = connect(opts.socket)
        s.once("connect", () => done(s))
        s.once("error", () => done(null))
      })
      if (socket) {
        const app = new Native(proc, socket)
        for (let j = 0; j < 50; j++) {
          if (((await app.call("windows")) as { windows: unknown[] }).windows.length) return app
          await pause(100)
        }
        await app.stop()
        throw new Error("the native app opened no window")
      }
      await pause(100)
    }
    proc.kill("SIGKILL")
    throw new Error("the native automation socket never opened")
  }

  call(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.next++
    return new Promise((done, fail) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        fail(new Error(`native ${method} did not answer in 15s`))
      }, 15_000)
      const over =
        <T>(then: (value: T) => void) =>
        (value: T) => {
          clearTimeout(timer)
          then(value)
        }
      this.waiting.set(id, { done: over(done), fail: over(fail) })
      this.socket.write(`${JSON.stringify({ id, method, params })}\n`)
    })
  }

  async settle(): Promise<void> {
    await this.call("idle", { timeout: 1500 }).catch((err) => {
      if (!String(err).includes("timeout")) throw err
    })
  }
  async tree(): Promise<Node[]> {
    return ((await this.call("tree")) as { nodes: Node[] }).nodes
  }
  async find(test: (node: Node) => boolean, what: string): Promise<Node> {
    for (let i = 0; i < 60; i++) {
      const hit = (await this.tree()).find(test)
      if (hit) return hit
      await pause(100)
    }
    throw new Error(`native: not found: ${what}`)
  }
  async press(key: string): Promise<void> {
    await this.find((node) => node.key === key, key)
    await this.call("act", { key, action: "press" })
    await this.settle()
  }
  async input(...events: InputEvent[]): Promise<void> {
    await this.call("input", { events })
    await this.settle()
  }
  key(key: string): Promise<void> {
    return this.input({ type: "key", key })
  }
  async at(key: string): Promise<{ x: number; y: number }> {
    const { bounds } = await this.find((node) => node.key === key && !!node.bounds, key)
    return { x: bounds!.x + bounds!.width / 2, y: bounds!.y + bounds!.height / 2 }
  }
  async hover(key: string): Promise<void> {
    await this.input({ type: "pointerMove", ...(await this.at(key)) })
  }
  async type(key: string, text: string): Promise<void> {
    await this.call("act", { key, action: "focus" })
    await this.input({ type: "text", text })
  }
  async wheel(dy: number): Promise<void> {
    await this.input({ type: "wheel", x: 860, y: 450, dx: 0, dy, precise: true })
  }
  async capture(): Promise<Buffer> {
    return Buffer.from(((await this.call("capture")) as { png: string }).png, "base64")
  }
  async stop(): Promise<void> {
    if (this.proc.exitCode !== null || this.proc.signalCode !== null) return
    const gone = new Promise((done) => this.proc.once("exit", done))
    this.proc.kill("SIGTERM")
    const timer = setTimeout(() => this.proc.kill("SIGKILL"), 4000)
    await gone
    clearTimeout(timer)
    this.socket.destroy()
  }
}
