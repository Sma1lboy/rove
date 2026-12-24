import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { loadavg, tmpdir } from "node:os"
import { join } from "node:path"
import { type BrowserContext, type Page, webkit } from "@playwright/test"
import { type Chat, seedChat } from "./cross/chat.ts"
import { conflict, hand, has, long, panel } from "./cross/page.ts"
import { PHONE, check, until, visit, walk } from "./docs/stand.ts"

const MODES = { off: {}, cpu: { WEBKIT_SKIA_ENABLE_CPU_RENDERING: "1" }, plain: { WEBKIT_USE_SKIA_FOR_COMPOSITION: "0" } } as const
type Mode = keyof typeof MODES
const ORDER = (process.env.LAB_ORDER ?? "off,cpu,off,cpu").split(",") as Mode[]
if (ORDER.some((mode) => !(mode in MODES))) throw new Error(`LAB_ORDER takes ${Object.keys(MODES).join(", ")}`)
const OUT = process.env.ROVE_DOCS_SHOTS ?? tmpdir()
mkdirSync(OUT, { recursive: true })
let chat: Chat
const { files, menu, mode: edit, quick, typeEnd } = hand(true)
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

const inPage = () => {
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
}

const applied = (mode: Mode) => {
  const pids = browserPids().filter((pid) => read(`/proc/${pid}/comm`).startsWith("WPEWebProcess"))
  const wanted = Object.entries(MODES[mode]).map(([key, value]) => `${key}=${value}`)
  const names = pids.flatMap((pid) => { try { return threads(pid).map((t) => t.name) } catch { return [] } })
  return {
    processes: pids.length,
    set: wanted.length === 0 ? "nothing to set" : pids.length > 0 && pids.every((pid) => wanted.every((one) => read(`/proc/${pid}/environ`).split("\0").includes(one))),
    drawing: [...new Set(names.filter((name) => /llvmpipe|gallium|SkiaGPU|SkiaCPU/i.test(name)).map((name) => name.replace(/\d+$/, "")))],
  }
}

const go = (n: number, mode: Mode) => async (unused: BrowserContext) => {
  await unused.close()
  const tag = `${mode}-${n}`
  const name = `round${n}.ts`
  const kept: string[] = []
  let beat = Date.now()
  let crashed = false
  const had = new Set(cores())
  const browser = await webkit.launch({ env: { ...process.env, ...MODES[mode] } as Record<string, string> })
  const context = await browser.newContext(PHONE)
  const result = { round: tag, applied: {} as unknown, passed: [] as string[], stuck: "", how: "", crashed: false, recovered: null as boolean | null, dumps: 0, unsaved: null as boolean | null, agentsFile: null as boolean | null, trouble: "", load: "" }
  try {
    await context.addInitScript(inPage)
    context.on("page", (page) => {
      page.on("console", (msg) => {
        const text = msg.text()
        if (text.startsWith("BEAT")) beat = Date.now()
        if (/^(BEAT|WORKER) /.test(text)) kept.push(`${new Date().toISOString().slice(11, 23)} ${text}`)
      })
      page.on("crash", () => { crashed = true; line("CRASH", { tag }) })
    })
    await writeFile(join(chat.dir, name), long("alpha"))
    const page = await visit(context, chat.task, true)
    let typed = false
    const watch = async (where: string, seconds: number) => {
      const from = Date.now()
      while (Date.now() - from < seconds * 1000) {
        let drawn = false
        const drawing = page.screenshot({ timeout: 240_000 }).then(() => { drawn = true }, () => {})
        await Promise.race([drawing, Bun.sleep(8000)])
        const quiet = Date.now() - beat > 6000
        if (!crashed && !quiet && drawn) {
          await Bun.sleep(1500)
          continue
        }
        const at = Date.now()
        result.stuck = `${where}, after ${Math.round((at - from) / 1000)} s`
        result.how = crashed ? "crash" : dumping() ? "writing a dump" : quiet ? "the page's clock stopped" : "the page runs, no picture comes"
        line("STUCK", { tag, where: result.stuck, how: result.how, beatAgo: at - beat, last: kept.slice(-4) })
        if (!crashed && !dumping()) await stacks(tag)
        while (!crashed && (Date.now() - beat > 3000 || !drawn) && Date.now() - at < 180_000) await Bun.sleep(1000)
        result.recovered = !crashed && drawn && Date.now() - beat <= 3000
        return false
      }
      result.passed.push(where)
      return true
    }
    const steps = async () => {
      await quick(page, name)
      await panel(page).getByText("v1 = 1").first().waitFor()
      result.applied = applied(mode)
      if (!(await watch("open file", 30))) return
      await edit(page, "Edit").then(() => has(page, "v1 = 1"))
      await typeEnd(page, "\nMINE")
      await writeFile(join(chat.dir, name), `// agent\n${long("alpha")}`)
      if (!(await has(page, "MINE")) || !(await until(async () => (await conflict(page).count()) === 1))) throw new Error("no unsaved text or no question")
      typed = true
      if (!(await watch("unsaved file", 60))) return
      await menu(page, "Terminal")
      await page.locator("[data-nav='view']").filter({ visible: true }).first().waitFor()
      await page.locator(".term-host canvas").filter({ visible: true }).first().waitFor()
      await watch("terminal", 60)
    }
    await steps().catch(async (e) => {
      result.trouble = String(e).split("\n").slice(0, 3).join(" ")
      line("TROUBLE", { tag, why: result.trouble, beatAgo: Date.now() - beat, dumping: dumping() })
      if (!crashed && !dumping() && Date.now() - beat > 6000) await stacks(tag)
    })
    result.crashed = crashed
    await until(async () => !dumping(), 120_000)
    if (typed) {
      const url = page.url()
      const opened = await race(75_000, async () => {
        await race(8000, () => page.close({ runBeforeUnload: false }))
        const again = await context.newPage()
        again.setDefaultTimeout(15_000)
        await again.goto(url)
        await again.locator(`[data-row='${chat.task}']`).filter({ visible: true }).first().click()
        await files(again)
        await quick(again, name)
        if (!(await has(again, "MINE", 4000))) await edit(again, "Edit")
        result.unsaved = await has(again, "MINE", 8000)
      })
      if (opened.got !== "ok") line("new page", { tag, opened })
      result.agentsFile = (await readFile(join(chat.dir, name), "utf8")).startsWith("// agent")
    }
  } catch (e) {
    result.trouble ||= String(e).split("\n").slice(0, 3).join(" ")
  }
  result.dumps = cores().filter((one) => !had.has(one)).length
  await race(15_000, () => browser.close())
  await until(async () => !dumping(), 120_000)
  const fresh = cores().filter((one) => !had.has(one))
  for (const row of fresh) coreStack(tag, row)
  writeFileSync(join(OUT, `beats-${tag}.txt`), kept.join("\n"))
  result.load = loadavg()[0]?.toFixed(1) ?? ""
  line("ROUND", { ...result, dumpsAfterClosing: fresh.length - result.dumps })
  check(`${tag}: all three steps ran and nothing stuck`, result.passed.length === 3 && !result.trouble, result.stuck || result.trouble)
}

await walk(ORDER.map((mode, i) => [`round ${i + 1}`, PHONE, go(i + 1, mode)] as const), {
  prepare: async () => {
    chat = await seedChat("Where the files are", (dir) => `Read ${dir}`)
  },
})
