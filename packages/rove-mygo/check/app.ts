import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { connect } from "node:net"
import { loadavg } from "node:os"
import { resolve } from "node:path"
import { spawn } from "bun"
import { TEST_APP } from "../scripts/build-app.ts"
import { BUILD, FONTS } from "../scripts/paths.ts"
import { TERMINAL_LIBRARY } from "../scripts/setup.ts"
import { clear, newRoot } from "./roots.ts"

const REPLY_LIMIT = 20_000

export const MOTION = process.env.ROVE_MYGO_MOTION === "full" ? "full" : "less"
export const sleep = Bun.sleep
export const atMost = (ms: number, work: Promise<unknown>) => Promise.race([work, sleep(ms)])

export async function until<T>(what: string, read: () => T | Promise<T>, limit = 30_000): Promise<NonNullable<T>> {
  for (const end = performance.now() + limit; performance.now() < end; await sleep(25)) {
    const value = await read()
    if (value) return value as NonNullable<T>
  }
  throw new Error(`gave up waiting for ${what}`)
}

const output = async (...command: string[]) => {
  const run = spawn(command, { stdout: "pipe", stderr: "pipe" })
  const late = setTimeout(() => run.kill("SIGKILL"), 15_000)
  const said = await new Response(run.stdout).text()
  clearTimeout(late)
  return said
}

// What the app and the computer were doing when no reply came.
async function explainSilence(pid: number, log: string, asked: string) {
  const file = resolve(BUILD, `check-no-reply-${pid}.txt`)
  const load = loadavg()
    .map((n) => n.toFixed(1))
    .join(" ")
  const [all] = await Promise.all([
    output("ps", "-Ao", "pid,stat,%cpu,time,comm", "-r"),
    output("sample", String(pid), "2", "-mayDie", "-file", file),
  ])
  const [head, ...rows] = all.split("\n")
  const own = rows.filter((row) => row.trim().startsWith(`${pid} `))
  const stacks = existsSync(file) ? readFileSync(file, "utf8") : "no sample was taken"
  console.log(
    [
      `--- no reply from ${pid} to ${asked}`,
      `load ${load}`,
      head,
      ...own,
      ...rows.slice(0, 8),
      "--- its log",
      readFileSync(log, "utf8").slice(-3000),
      `--- its stacks, whole in ${file}`,
      ...stacks
        .split("\n")
        .slice(0, 200)
        .map((line) => line.slice(0, 180)),
      `--- end of ${pid}`,
    ].join("\n"),
  )
}

async function lines(path: string, silent: (asked: string) => Promise<unknown>) {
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
        const late = setTimeout(async () => {
          await silent(line.slice(0, 80)).catch((error) => console.log(`no sample: ${error}`))
          no(new Error(`no reply in 20 s to ${line.slice(0, 80)}`))
        }, REPLY_LIMIT)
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
      ROVE_MYGO_MOTION: MOTION,
      ROVE_MYGO_EVAL: `${root}/eval`,
      MYGO_AUTOMATION: `${root}/auto`,
      MYGO_GHOSTTY_VT: TERMINAL_LIBRARY,
      ...(env.ROVE_MYGO_URL ? {} : { ROVE_MYGO_DEMO: "1" }),
      ...env,
      ...(env.ROVE_MYGO_LATENCY && { ROVE_MYGO_LATENCY: `${root}/latency` }),
    },
    stdout: Bun.file(log),
    stderr: Bun.file(log),
  })
  const discard = () => {
    app.kill("SIGKILL")
    clear(root)
  }
  let told: Promise<unknown> | undefined
  const silent = (asked: string) => (told ??= explainSilence(app.pid, log, asked))
  const scripts = await lines(`${root}/eval`, silent)
  const port = await lines(`${root}/auto`, silent)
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
      await atMost(3000, app.exited)
      discard()
    },
  }
}
export type App = Awaited<ReturnType<typeof launch>>
