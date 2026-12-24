import { execFileSync, spawnSync } from "node:child_process"
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { mkdtemp } from "node:fs/promises"
import { loadavg, tmpdir } from "node:os"
import { join } from "node:path"
import { type Page, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const [label, checkout, round, out] = process.argv.slice(2) as [string, string, string, string]
const PAGE = process.env.FREEZE_PAGE ?? "terminal"
const STAY = PAGE === "beat" ? 100_000 : 60_000
const cpu = process.env.WEBKIT_SKIA_ENABLE_CPU_RENDERING === "1"
const STALL = 5_000
const WAIT = 120_000
const began = Date.now()
const say = (kind: string, about: unknown = {}) => console.log(`${new Date().toISOString().slice(11, 23)} ${kind} ${JSON.stringify(about)}`)
const read = (path: string) => {
  try {
    return readFileSync(path, "utf8").trim()
  } catch {
    return ""
  }
}
const root$ = (args: string[], ms = 45_000) => {
  const r = spawnSync("sudo", args, { encoding: "utf8", timeout: ms, maxBuffer: 1 << 27 })
  return `${r.stdout ?? ""}${r.stderr ?? ""}`
}

interface Proc {
  pid: number
  name: string
  state: string
  ticks: number
}
const procs = (): Proc[] =>
  readdirSync("/proc").flatMap((pid) => {
    const [, name, rest] = /^\d+ \((.*)\) (.*)$/s.exec(/^\d+$/.test(pid) ? read(`/proc/${pid}/stat`) : "") ?? []
    if (!rest || !/^(MiniBrowser|WPE)/.test(name as string)) return []
    const at = rest.split(" ")
    return at[0] === "Z" ? [] : [{ pid: Number(pid), name: name as string, state: at[0] as string, ticks: Number(at[11]) + Number(at[12]) }]
  })
const kernel = () => root$(["journalctl", "-k", "--no-pager", "-o", "short-iso-precise", `--since=@${Math.floor(began / 1000)}`]).split("\n").filter((l) => /trap|segfault|oom|killed process|general protection/i.test(l))
const usage = async () => {
  const a = procs()
  await Bun.sleep(1000)
  const before = new Map(a.map((p) => [p.pid, p.ticks]))
  return procs().map((p) => ({ who: `${p.name}:${p.pid}`, state: p.state, cpu: p.ticks - (before.get(p.pid) ?? p.ticks), mb: Math.round(Number(/VmRSS:\s+(\d+)/.exec(read(`/proc/${p.pid}/status`))?.[1] ?? 0) / 1024) }))
}

let shots = 0
const capture = (why: string) => {
  const n = ++shots
  for (const p of procs()) {
    const threads = readdirSync(`/proc/${p.pid}/task`).map((t) => {
      const at = `/proc/${p.pid}/task/${t}`
      const stat = read(`${at}/stat`).split(") ")[1]?.split(" ") ?? []
      return `${t}\t${read(`${at}/comm`)}\t${stat[0]}\tcpu ${Number(stat[11]) + Number(stat[12])}\t${root$(["cat", `${at}/wchan`]).trim()}`
    })
    const file = join(out, `stack-${n}-${p.name}-${p.pid}.txt`)
    writeFileSync(file, `${why}\n${read(`/proc/${p.pid}/status`)}\n\n${threads.join("\n")}\n`)
  }
  if (kernel().length) return say("no stacks, a crash is on record", { n })
  for (const p of procs())
    appendFileSync(join(out, `stack-${n}-${p.name}-${p.pid}.txt`), `\n${root$(["gdb", "-p", String(p.pid), "-batch", "-nx", "-ex", "set pagination off", "-ex", "set debuginfod enabled off", "-ex", "thread apply all bt 30"])}`)
  say("stacks", { n, why })
}

const root = await mkdtemp(join(tmpdir(), PREFIX))
claim(root)
const roveDir = join(checkout, "packages/rove")
const version = JSON.parse(readFileSync(join(roveDir, "package.json"), "utf8")).version as string
let crash = 0
let gone = 0
let stalled = 0
let recovered = 0
let looks = 0
let why = ""
let atStall: unknown = null
let atEnd: unknown = null
let peak = 0
const home = await seedHome("full", root, roveDir, version)
const task = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks.find((one) => one.title === "Fix login redirect loop")?.id as string
const work = await worktree(home, task)
const lines = Array.from({ length: 400 }, (_, i) => `export const v${i + 1} = ${i + 1}`).join("\n")
writeFileSync(join(work, "long.ts"), lines)
const bridge = await startBridge(home)
const browser = await webkit.launch()
const main = procs().find((p) => p.name === "MiniBrowser")?.pid
browser.on("disconnected", () => say("disconnected"))
const over = () => {
  if (main && !gone && !procs().some((p) => p.pid === main)) {
    gone = Date.now()
    say("BROWSER GONE")
  }
  return Boolean(gone || crash)
}

const look = async (page: Page, ms: number): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(1000)) {
    const from = Date.now()
    let answered = false
    const both = Promise.all([page.locator("body").innerText({ timeout: 0 }), page.screenshot({ timeout: 0 })]).then(
      () => { answered = true },
      (e) => say("refused", { why: String(e).split("\n")[0] }),
    )
    await Promise.race([both, Bun.sleep(STALL)])
    looks++
    if (looks % 5 === 0) {
      const now = await usage()
      peak = Math.max(peak, ...now.map((p) => p.mb))
      say("memory", now)
    }
    if (answered) continue
    if (over()) return false
    stalled ||= Date.now()
    atStall = await usage()
    say("STALL", { load: loadavg()[0]?.toFixed(1), atStall })
    capture("at the stall")
    for (let again = false; !answered && !over() && Date.now() - from < WAIT; ) {
      await Promise.race([both, Bun.sleep(5000)])
      if (!answered && !again && Date.now() - from > 60_000) {
        again = true
        capture("a minute later")
      }
    }
    atEnd = await usage()
    say(answered ? "RECOVERED" : over() ? "ENDED" : "NEVER", { after: Date.now() - from, atEnd })
    if (!answered) return false
    recovered++
  }
  return true
}

try {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })).newPage()
  page.setDefaultTimeout(20_000)
  page.on("crash", () => {
    crash ||= Date.now()
    say("CRASH")
  })
  await page.addInitScript(([id, view]) => {
    if (window !== window.top) return
    localStorage.setItem("rove.web.panels", JSON.stringify({ [id]: { columns: [{ kind: "files" }], weights: {} } }))
    localStorage.setItem("rove.web.panelOpen", "1")
    localStorage.setItem("rove.web.phoneView", JSON.stringify({ [`${id}::tab-1`]: view }))
  }, [task, PAGE === "file" || PAGE === "edit" ? "files" : "terminal"] as [string, string])
  if (PAGE === "beat")
    await page.addInitScript(() => {
      if (window !== window.top) return
      let frames = 0
      const tick = () => {
        frames++
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      setInterval(() => {
        console.log(`BEAT frames=${frames} canvases=${document.querySelectorAll("canvas").length}`)
        frames = 0
      }, 1000)
    })
  let beats = 0
  page.on("console", (m) => {
    if (m.text().startsWith("BEAT") && ++beats % 10 === 0) say("beat", m.text())
  })
  try {
    await page.goto(bridge.url)
    await page.locator(`[data-row='${task}']`).filter({ visible: true }).first().click()
    if (PAGE === "file") {
      const row = page.locator("section[data-kind='files']").filter({ visible: true }).getByText("long.ts", { exact: true }).first()
      await row.waitFor()
      await page.waitForTimeout(3000)
      await row.click()
      await page.getByText("v1 = 1").filter({ visible: true }).first().waitFor()
    } else if (PAGE === "edit") {
      const { conflict, hand, has } = await import(join(checkout, "packages/rove-harness/e2e/cross/page.ts"))
      const { mode, quick, typeEnd } = hand(true)
      writeFileSync(join(work, "edit1.ts"), lines)
      await quick(page, "edit1.ts")
      await mode(page, "Edit")
      if (!(await has(page, "v1 = 1"))) throw new Error("the editor did not open")
      await typeEnd(page, "\nMINE")
      writeFileSync(join(work, "edit1.ts"), `// agent\n${lines}`)
      await conflict(page).first().waitFor()
    } else await page.waitForTimeout(3000)
  } catch (e) {
    why = String(e).split("\n").slice(0, 2).join(" ")
    say("not opened", { why })
  }
  if (label === "selftest")
    setTimeout(() => {
      for (const p of procs()) if (/^WPEWeb/.test(p.name)) root$(["kill", "-STOP", String(p.pid)])
      say("paused on purpose")
    }, 2000)
  const fine = await look(page, why ? 1000 : STAY)
  if (fine) await Promise.race([page.screenshot({ path: join(out, "end.png") }), Bun.sleep(10_000)])
} catch (e) {
  why = String(e).split("\n").slice(0, 2).join(" ")
  say("error", { why })
}
await Bun.sleep(1500)
over()
const alive = procs()
const log = kernel()
const ill = log.filter((l) => l.includes("invalid opcode"))
const web = alive.some((p) => /^WPEWeb/.test(p.name))
const kind = ill.length
  ? "sigill"
  : gone
    ? "browser-exit"
    : crash || !web
      ? "other-crash"
      : stalled && !recovered
        ? "alive-stuck"
        : why
          ? "void"
          : recovered
            ? "alive-recovered"
            : "ok"
const row = { page: PAGE, cpu, label, version, round, kind, seconds: Math.round((Date.now() - began) / 1000), stalledAfter: stalled ? Math.round((stalled - began) / 1000) : null, recovered, crash: Boolean(crash), gone: Boolean(gone), ill: ill.length, kernel: log, looks, peak, atStall, atEnd, why }
say("ROUND", row)
appendFileSync(join(out, "../results.jsonl"), `${JSON.stringify(row)}\n`)
await Promise.race([browser.close().catch(() => {}), Bun.sleep(8000)])
await Promise.race([stopBridge(bridge), Bun.sleep(8000)])
stopHome(home)
await release(root, false)
for (const p of procs()) root$(["kill", "-9", String(p.pid)])
process.exit(0)
