import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { loadavg, tmpdir } from "node:os"
import { join } from "node:path"
import type { BrowserContext, Page } from "@playwright/test"
import { type Chat, seedChat } from "./cross/chat.ts"
import { ENGINE, conflict, hand, has, long, panel } from "./cross/page.ts"
import { PHONE, check, home, until, visit, walk } from "./docs/stand.ts"
import { api, worktree } from "./tour/seed.ts"

const CASES = ["base", "xterm", "noedit", "noconflict", "silent", "nopictures", "straight", "file", "unsaved"] as const
const CASE = (process.env.LAB_CASE ?? "base") as (typeof CASES)[number]
if (!CASES.includes(CASE)) throw new Error(`LAB_CASE is one of ${CASES.join(", ")}`)
const CPU = process.env.LAB_CPU === "1"
if (CPU) process.env.WEBKIT_SKIA_ENABLE_CPU_RENDERING = "1"
const ROUNDS = Number(process.env.LAB_ROUNDS ?? 3)
const SECONDS = Number(process.env.LAB_SECONDS ?? 100)
const OUT = process.env.ROVE_DOCS_SHOTS ?? tmpdir()
mkdirSync(OUT, { recursive: true })
let chat: Chat
const { files, menu, mode, quick, typeEnd } = hand(true)
const line = (kind: string, about: Record<string, unknown>) => console.log(`${new Date().toISOString().slice(11, 23)} ${kind} ${JSON.stringify(about)}`)
const race = async (ms: number, act: () => Promise<unknown>) => {
  const from = Date.now()
  const got = await Promise.race([act().then(() => "ok", (e) => `error ${String(e).split("\n")[0]}`), Bun.sleep(ms).then(() => "no answer")])
  return { got, ms: Date.now() - from }
}
const read = (path: string) => {
  try {
    return readFileSync(path, "utf8").trim()
  } catch {
    return ""
  }
}
const run = (cmd: string, args: string[], ms: number) => {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", timeout: ms, maxBuffer: 1 << 27, stdio: ["ignore", "pipe", "pipe"] })
  } catch (e) {
    const { stdout, stderr } = e as { stdout?: string; stderr?: string }
    return `${stdout ?? ""}\nFAILED ${String(e).split("\n")[0]}\n${stderr ?? ""}`
  }
}
const browserPids = () =>
  readdirSync("/proc")
    .filter((pid) => /^\d+$/.test(pid) && /WebKit|MiniBrowser|WPE/i.test(`${read(`/proc/${pid}/comm`)} ${read(`/proc/${pid}/cmdline`).split("\0")[0]}`))
    .filter((pid) => !/^(bash|sh|node|bun|sudo|gdb)$/.test(read(`/proc/${pid}/comm`)))
const threads = (pid: string) =>
  readdirSync(`/proc/${pid}/task`).map((tid) => {
    const stat = read(`/proc/${pid}/task/${tid}/stat`)
    const at = stat.slice(stat.lastIndexOf(")") + 2).split(" ")
    return { tid, name: read(`/proc/${pid}/task/${tid}/comm`), state: at[0], ticks: Number(at[11]) + Number(at[12]) }
  })
const dumping = () => readdirSync("/proc").some((pid) => /^\d+$/.test(pid) && read(`/proc/${pid}/comm`).startsWith("systemd-coredum"))
const cores = () => {
  const text = run("sudo", ["-n", "coredumpctl", "list", "--no-pager", "--no-legend"], 20_000)
  return text.split("\n").filter((row) => /SIG/.test(row))
}
const coreStack = (tag: string, row: string) => {
  const pid = /\s(\d+)\s+\d+\s+\d+\s+SIG/.exec(row)?.[1]
  if (!pid) return line("core", { tag, row, pid: "not read" })
  const info = run("sudo", ["-n", "coredumpctl", "info", pid, "--no-pager"], 60_000)
  const bt = run("sudo", ["-n", "coredumpctl", "debug", pid, "--debugger=gdb", "-A", "-batch -nx -ex 'set pagination off' -ex bt -ex 'info registers' -ex 'x/6i $pc' -ex 'info sharedlibrary' -ex 'thread apply all bt 40'"], 180_000)
  const file = `core-${tag}-${pid}.txt`
  writeFileSync(join(OUT, file), `${row}\n\n${info}\n\n==== gdb\n${bt}`)
  line("core", { tag, row, file, top: info.split("\n").filter((l) => /^\s+(#\d+|Stack trace)/.test(l)).slice(0, 14) })
}
const stacks = async (tag: string) => {
  for (let shot = 1; shot <= 3; shot++) {
    for (const pid of browserPids()) {
      const name = read(`/proc/${pid}/comm`)
      let busy: unknown = "gone"
      try {
        const before = new Map(threads(pid).map((t) => [t.tid, t.ticks]))
        await Bun.sleep(1000)
        const now = threads(pid)
        busy = { main: now.find((t) => t.tid === pid)?.state, threads: now.length, cpu: now.map((t) => ({ ...t, percent: t.ticks - (before.get(t.tid) ?? t.ticks) })).filter((t) => t.percent > 1).map((t) => `${t.name}:${t.tid} ${t.state} ${t.percent}%`) }
      } catch {}
      const file = `stack-${tag}-${shot}-${name}-${pid}.txt`
      const text = run("sudo", ["-n", "gdb", "-p", pid, "-batch", "-nx", "-ex", "set pagination off", "-ex", "info sharedlibrary", "-ex", "thread apply all bt 60"], 60_000)
      writeFileSync(join(OUT, file), `${JSON.stringify(busy)}\n${text}`)
      line("stack", { shot, pid, name, busy, file, kernel: run("sudo", ["-n", "cat", `/proc/${pid}/stack`], 5000).trim().split("\n").slice(0, 4) })
    }
    await Bun.sleep(5000)
  }
}

const inPage = (which: string) => {
  if (window !== window.top) return
  let frames = 0
  const raf = window.requestAnimationFrame.bind(window)
  const tick = () => {
    frames++
    raf(tick)
  }
  raf(tick)
  let n = 0
  setInterval(() => {
    n++
    const canvases = [...document.querySelectorAll("canvas")].map((c) => `${c.className || "gl"} ${c.width}x${c.height}`)
    console.log(`BEAT ${n} frames=${frames} seen=${document.visibilityState} canvases=${canvases.join(",")}`)
    frames = 0
  }, 1000)
  const Real = window.Worker
  let made = 0
  window.Worker = class extends Real {
    readonly n = ++made
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options)
      console.log(`WORKER ${this.n} made ${String(url).split("/").pop()}`)
    }
    terminate() {
      console.log(`WORKER ${this.n} ended`)
      super.terminate()
    }
  }
  if (which === "xterm") history.replaceState(null, "", `${location.pathname}?term=xterm${location.hash}`)
}

const drawnBy = (page: Page) =>
  page.evaluate(() => ({ url: location.search, xterm: document.querySelectorAll(".xterm").length, ghostty: document.querySelectorAll(".gespenst").length, agent: navigator.userAgent }))

const go = (n: number) => async (context: BrowserContext) => {
  const tag = `${CASE}${CPU ? "-cpu" : ""}-${n}`
  const say = (what: string, ok: boolean, detail: unknown = "") => check(`${ENGINE} ${tag}: ${what}`, ok, detail)
  const name = `freeze${n}.ts`
  const kept: string[] = []
  let beat = Date.now()
  let out = 0
  let crashed = 0
  const had = new Set(cores())
  await context.addInitScript(inPage, CASE)
  context.on("page", (page) => {
    page.on("console", (msg) => {
      const text = msg.text()
      if (text.startsWith("BEAT")) beat = Date.now()
      if (text.startsWith("WORKER")) line("worker", { tag, text })
      if (!/^(BEAT|WORKER) /.test(text) && msg.type() !== "error") return
      kept.push(`${new Date().toISOString().slice(11, 23)} ${text}`)
      if (kept.length > 4000) kept.splice(0, 2000)
    })
    page.on("crash", () => { crashed = Date.now(); line("CRASH", { tag, beatAgo: crashed - beat }) })
    page.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => { out += payload.length }))
  })
  await writeFile(join(chat.dir, name), long("alpha"))
  const page = await visit(context, chat.task, true)
  const typed = CASE !== "straight" && CASE !== "noedit" && CASE !== "file"
  if (CASE !== "straight") {
    await quick(page, name)
    await panel(page).getByText("v1 = 1").first().waitFor()
  }
  if (typed) {
    await mode(page, "Edit")
    await has(page, "v1 = 1")
    await typeEnd(page, "\nMINE")
    if (CASE !== "noconflict") {
      await writeFile(join(chat.dir, name), `// agent\n${long("alpha")}`)
      say("unsaved text and its question", (await has(page, "MINE")) && (await until(async () => (await conflict(page).count()) === 1)))
    }
  }
  if (CASE !== "file" && CASE !== "unsaved") {
    const view = page.locator("[data-nav='view']").filter({ visible: true })
    if (!(await view.count())) await menu(page, "Terminal")
    else if (!(await page.getByRole("button", { name: "Views: Terminal", exact: true }).filter({ visible: true }).count())) {
      await view.first().click()
      await page.locator("dialog[open]").getByText("Terminal", { exact: true }).filter({ visible: true }).click()
    }
    await view.first().waitFor()
    await page.locator(".term-host canvas").filter({ visible: true }).first().waitFor()
  }
  line("draws with", { tag, by: await drawnBy(page).catch((e) => String(e)) })
  const names = browserPids().flatMap((pid) => { try { return threads(pid).map((t) => `${read(`/proc/${pid}/comm`)}/${t.name}`) } catch { return [] } })
  line("threads", { tag, gpu: names.filter((name) => /gpu|gallium|llvmpipe|skia|worker/i.test(name)) })
  const from = Date.now()
  out = 0
  let frozen = 0
  let how = ""
  let drawing: Promise<unknown> = Promise.resolve()
  let drawn = true
  while (Date.now() - from < SECONDS * 1000 && !frozen) {
    drawn = CASE === "nopictures"
    if (!drawn) drawing = page.screenshot({ timeout: 240_000 }).then(() => { drawn = true }, (e) => line("picture failed", { tag, why: String(e).split("\n")[0] }))
    await Promise.race([drawing, Bun.sleep(drawn ? 0 : 8000)])
    if (crashed || Date.now() - beat > 6000 || !drawn) {
      frozen = Date.now()
      how = crashed ? "crash" : Date.now() - beat > 6000 ? "the page's own clock stopped" : "the page runs, no picture comes"
    }
    await Bun.sleep(1500)
  }
  line("watched", { tag, seconds: Math.round((Date.now() - from) / 1000), how, crashed: crashed > 0, dumping: dumping(), beatAgo: Date.now() - beat, terminalBytes: out, load: loadavg()[0]?.toFixed(1) })
  if (frozen) {
    line("last words", { tag, said: kept.slice(-12) })
    if (!crashed && !dumping()) await stacks(tag)
    while (!crashed && (Date.now() - beat > 3000 || !drawn) && Date.now() - frozen < 180_000) await Bun.sleep(1000)
    line("after waiting", { tag, back: !crashed && drawn && Date.now() - beat <= 3000, crashed: crashed > 0, dumping: dumping(), waited: Date.now() - frozen })
  }
  await until(async () => !dumping(), 120_000)
  for (const row of cores().filter((one) => !had.has(one))) coreStack(tag, row)
  writeFileSync(join(OUT, `beats-${tag}.txt`), kept.join("\n"))
  say("the page keeps running", !frozen)
  if (!typed || CASE === "noconflict") return
  if (frozen) await race(10_000, () => page.close({ runBeforeUnload: false }))
  const again = await context.newPage()
  again.setDefaultTimeout(15_000)
  const opened = await race(60_000, async () => {
    if (!frozen) await page.close()
    await again.goto(page.url())
    await again.locator(`[data-row='${chat.task}']`).filter({ visible: true }).first().click()
    await files(again)
    await quick(again, name)
    if (!(await has(again, "MINE", 4000))) await mode(again, "Edit")
  })
  say("a new page has the unsaved text", opened.got === "ok" && (await has(again, "MINE", 8000)), opened)
  say("and the agent's file is untouched", (await readFile(join(chat.dir, name), "utf8")).startsWith("// agent"))
}

line("switches this WebKit knows", { skia: [...new Set(run("bash", ["-c", "grep -haoE 'WEBKIT_SKIA[A-Z_]+' ~/.cache/ms-playwright/webkit-*/minibrowser-wpe/lib/libWPEWebKit*.so* || true"], 60_000).split("\n").filter(Boolean))] })
await walk(Array.from({ length: ROUNDS }, (_, i) => [`round ${i + 1}`, PHONE, go(i + 1)] as const), {
  prepare: async (root) => {
    if (CASE !== "silent") {
      chat = await seedChat("Where the files are", (dir) => `Read ${dir}`)
      return
    }
    const { taskId } = api(home, ["add", "--repo", join(root, "acme-web"), "--no-parent", "--title", "Says nothing", "--worktree-name", "wigeon", "--command", "sleep 100000", "--start"]) as { taskId: string }
    chat = { task: taskId, dir: await worktree(home, taskId) }
  },
})
