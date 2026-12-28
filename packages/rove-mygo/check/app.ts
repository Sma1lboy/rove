import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { connect } from "node:net"
import { resolve } from "node:path"
import { type Subprocess, spawn } from "bun"
import { TEST_APP } from "../scripts/build-app.ts"
import { BUILD, FONTS } from "../scripts/paths.ts"
import { TERMINAL_LIBRARY } from "../scripts/setup.ts"

const REPLY_LIMIT = 20_000
const running = new Set<Subprocess>()
const killAll = () => {
  for (const app of running) app.kill("SIGKILL")
}
process.on("exit", killAll)
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(1))

export const sleep = Bun.sleep
export const newRoot = (name: string) => mkdtempSync(`/tmp/rmg-${name}-`)

export async function until<T>(what: string, read: () => T | Promise<T>, limit = 30_000): Promise<NonNullable<T>> {
  for (const end = performance.now() + limit; performance.now() < end; await sleep(25)) {
    const value = await read()
    if (value) return value as NonNullable<T>
  }
  throw new Error(`gave up waiting for ${what}`)
}

async function lines(path: string) {
  await until(path, () => existsSync(path))
  const socket = connect(path)
  const waiting: ((line: string) => void)[] = []
  let rest = ""
  socket.on("error", () => {})
  socket.on("data", (data) => {
    rest += data
    for (let i = rest.indexOf("\n"); i >= 0; i = rest.indexOf("\n")) {
      waiting.shift()?.(rest.slice(0, i))
      rest = rest.slice(i + 1)
    }
  })
  return {
    ask: (line: string) =>
      new Promise<string>((ok, no) => {
        const late = setTimeout(() => no(new Error(`no reply in 20 s to ${line.slice(0, 80)}`)), REPLY_LIMIT)
        waiting.push((reply) => {
          clearTimeout(late)
          ok(reply)
        })
        socket.write(`${line}\n`)
      }),
    end: () => socket.destroy(),
  }
}

export async function launch(env: Record<string, string> = {}) {
  const root = newRoot("app")
  mkdirSync(`${root}/home/Library/Logs`, { recursive: true })
  const log = `${root}/log`
  const app = spawn([TEST_APP], {
    env: {
      PATH: process.env.PATH!,
      TMPDIR: root,
      HOME: `${root}/home`,
      LANG: "en_US.UTF-8",
      ROVE_MYGO_JS: resolve(BUILD, "js"),
      ROVE_MYGO_FONTS: FONTS,
      ROVE_MYGO_LANG: "en",
      ROVE_MYGO_QUIET: "1",
      ROVE_MYGO_EVAL: `${root}/eval`,
      MYGO_AUTOMATION: `${root}/auto`,
      MYGO_GHOSTTY_VT: TERMINAL_LIBRARY,
      ...(env.ROVE_MYGO_URL ? {} : { ROVE_MYGO_DEMO: "1" }),
      ...env,
    },
    stdout: Bun.file(log),
    stderr: Bun.file(log),
  })
  running.add(app)
  const discard = () => {
    app.kill("SIGKILL")
    running.delete(app)
    rmSync(root, { recursive: true, force: true })
  }
  const scripts = await lines(`${root}/eval`)
  const port = await lines(`${root}/auto`)
  let id = 0
  const call = async (method: string, params: unknown = {}): Promise<any> => {
    const reply = JSON.parse(await port.ask(JSON.stringify({ id: ++id, method, params })))
    if (reply.error) throw new Error(`${method}: ${JSON.stringify(reply.error)}`)
    return reply.result
  }
  const ev = async (script: string): Promise<any> => {
    const reply = JSON.parse(await scripts.ask(JSON.stringify(script)))
    if (reply.error) throw new Error(`${reply.error}\nin ${script.slice(0, 200)}`)
    return reply.value
  }
  const input = (...events: any[]) => call("input", { events })
  const key = (k: string) => (k === " " ? "Space" : k)
  try {
    await until("the page", () => ev("!!globalThis.document?.getElementById('root')?.first"), 30_000)
  } catch (error) {
    const said = readFileSync(log, "utf8").slice(0, 2000)
    discard()
    throw new Error(`${error}\n${said}`)
  }
  return {
    pid: app.pid,
    root,
    ev,
    call,
    input,
    click: (x: number, y: number) => input({ type: "click", x, y }),
    press: (k: string) => input({ type: "key", key: k }),
    type: async (text: string) => {
      for (const ch of text)
        await input({ type: "keyDown", key: key(ch) }, { type: "text", text: ch }, { type: "keyUp", key: key(ch) })
    },
    shot: async (path: string) => {
      await Bun.write(path, Buffer.from((await call("capture")).png, "base64"))
    },
    log: () => readFileSync(log, "utf8"),
    exited: app.exited,
    close: async () => {
      scripts.end()
      port.end()
      app.kill("SIGTERM")
      await Promise.race([app.exited, sleep(3000)])
      discard()
    },
  }
}
export type App = Awaited<ReturnType<typeof launch>>
