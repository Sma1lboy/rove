import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, readdir, rename } from "node:fs/promises"
import { loadavg } from "node:os"
import { join, resolve } from "node:path"
import { hopFrom, site, elsewhere } from "./browser-place/site.ts"
import { docsWalk, enter, filesFirst } from "./iphone/docs.ts"
import { Stopped, bootPhone, closeSafari, crashReports, killed, phoneOn, picture, processes, stopPhone } from "./iphone/phone.ts"
import { placeWalk } from "./iphone/place.ts"
import type { Step } from "./iphone/walk.ts"
import { wordsWalk } from "./iphone/words.ts"
import { api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const ROUNDS = Number(process.env.PHONE_ROUNDS ?? 1)
const ONLY = process.env.PHONE_ONLY
const STEPS = process.env.PHONE_STEPS && new RegExp(process.env.PHONE_STEPS)
const MOST_LOAD = Number(process.env.PHONE_MOST_LOAD ?? 1000)
const OUT = process.env.PHONE_OUT ?? "/tmp/iphone-walk"
await mkdir(OUT, { recursive: true })
const root = await mkdtemp("/tmp/ip-")
const roveDir = join(REPO, "packages/rove")
const home = await seedHome("full", root, roveDir, JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version, undefined, `node ${join(REPO, "packages/rove-harness/e2e/away/claude.mjs")}`)
const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
const idOf = (title: string) => tasks.find((one) => one.title === title)?.id as string
const [A, B] = [idOf("Fix login redirect loop"), idOf("Dark mode for settings page")]
const docs = (api(home, ["doc-list", "--task-id", A]) as { dir: string }).dir
await mkdir(docs, { recursive: true })
const files = await worktree(home, B)
const bridge = await startBridge(home)
const hop = hopFrom(Number(new URL(bridge.url).port))
const port = await new Promise<number>((done) => hop.listen(0, "127.0.0.1", () => done((hop.address() as { port: number }).port)))
const address = new URL(bridge.url)
address.port = String(port)
address.hash = `token=${(await readFile(join(home.home, ".rove", "bridge", "token"), "utf8")).trim()}`

const began = Date.now()
const device = bootPhone()
console.log(`PHONE ${JSON.stringify(device)}, started in ${Math.round((Date.now() - began) / 1000)} s`)
const phone = phoneOn(address.href, join(OUT, "trace.txt"))
const rows: Record<string, unknown>[] = []
let red = 0
let stopped = ""
let shots = 0
const walks = { docs: docsWalk, "browser-place": placeWalk, words: wordsWalk, orders: (walk: Parameters<typeof wordsWalk>[0]) => wordsWalk(walk, true) }
const ORDER = (process.env.PHONE_ORDER?.split(",") ?? (ONLY ? [ONLY] : ["docs", "browser-place", "words"])) as (keyof typeof walks)[]
const MOST_LEAVES = { docs: 0, "browser-place": Number(process.env.PHONE_MOST_LEAVES ?? 1), words: 3, orders: 9 }

async function walk(round: number, name: keyof typeof walks): Promise<void> {
  const since = Date.now()
  if (name === "docs") {
    const old = join(root, `docs-before-${round}`)
    await mkdir(old, { recursive: true })
    for (const one of await readdir(docs)) await rename(join(docs, one), join(old, one))
  }
  let checks = 0
  const failed: string[] = []
  const check = (what: string, ok: boolean, detail: unknown = "") => {
    checks++
    console.log(`${ok ? "✓" : "✗"} ${round} ${name}: ${what}${ok || detail === "" ? "" : `: ${JSON.stringify(detail)}`}`)
    if (!ok) failed.push(what)
  }
  const steps: readonly Step[] = walks[name]({ phone, A, B, home: home.home, dir: name === "browser-place" ? files : docs, check })
  const mine = steps.filter(([what], i) => !STEPS || i === 0 || STEPS.test(what))
  let done = 0
  let silent = 0
  const known: string[] = []
  let starts = 0
  let asked = 0
  const tally = () => {
    const { boots, wanted } = phone.counts()
    return { boots, wanted }
  }
  const open = phone.open
  const counted = { ...phone, open: async (storage: Record<string, string>) => {
    const was = tally()
    starts += was.boots
    asked += was.wanted
    await open(storage)
  } }
  const run = walks[name]({ phone: counted, A, B, home: home.home, dir: name === "browser-place" ? files : docs, check }).filter(([what]) => mine.some(([one]) => one === what))
  phone.forget(MOST_LEAVES[name])
  const seen = { GPU: new Set<number>(), WebContent: new Set<number>() }
  for (const [what, want, body] of run) {
    if (loadavg()[0]! > MOST_LOAD) throw new Stopped(`this computer is too busy: ${loadavg()[0]}`)
    const from = checks
    const bad = failed.length
    const strayed = phone.strays.length
    const at = Date.now()
    try {
      await body()
      if (checks - from !== want) check(`${what}: made ${checks - from} checks, not ${want}`, false)
      else done++
    } catch (err) {
      if (err instanceof Stopped) throw err
      check(`${what}: ${err instanceof Error ? err.message : err}`, false)
      silent = String(err).includes("no answer within") ? silent + 1 : 0
      if (process.env.PHONE_ON_SILENCE && String(err).includes("no answer within")) spawnSync(process.env.PHONE_ON_SILENCE, [join(OUT, `silent-${name}-${round}-${what.replace(/\W+/g, "-")}.txt`)], { stdio: "inherit", timeout: 60_000 })
    }
    phone.guard()
    const opened = phone.strays.slice(strayed)
    if (failed.length > bad && name === "browser-place" && what === "link and Back" && opened[0]?.click === "#next" && opened[0].path === "/next" && opened[0].after < 5000) {
      known.push(`${what}: Rove opened itself in the preview`, ...failed.splice(bad))
      if (checks - from === want) done--
    }
    const lost = done === 0
    if (failed.length && shots < 30 && checks > from) picture(join(OUT, `${name}-${round}-${what.replace(/\W+/g, "-")}.png`)), shots++
    const live = processes()
    for (const pid of live.GPU) seen.GPU.add(pid)
    for (const pid of live.WebContent) seen.WebContent.add(pid)
    const reports = crashReports(since)
    if (reports.length) throw new Stopped(`crash reports: ${reports.join(", ")}`)
    const errors = await phone.run((_, h) => h.errors()).catch(() => ["the page did not answer"])
    if (lost) await phone.run(() => document.body.innerText.slice(0, 600)).then((text) => console.log(`  on screen: ${JSON.stringify(text)}`), () => {})
    console.log(`  ${what}: ${Math.round((Date.now() - at) / 100) / 10} s${errors.length ? `, page errors ${JSON.stringify(errors).slice(0, 400)}` : ""}`)
    if (lost || silent > 1) break
    if (failed.length > bad) await phone.run(async (_, h) => {
      for (const box of h.all("dialog[open]").reverse()) box.dispatchEvent(new Event("cancel", { cancelable: true }))
      await h.sleep(500)
      return h.all("dialog[open]").length
    }).then((left) => left && console.log(`  ${left} dialogs stayed open`), () => {})
  }
  const last = tally()
  starts += last.boots
  asked += last.wanted
  picture(join(OUT, `${name}-${round}-end.png`))
  closeSafari()
  await Bun.sleep(4000)
  const reports = crashReports(since)
  const whole = done + known.filter((one) => one.endsWith("Rove opened itself in the preview")).length === run.length && run.length === steps.length
  const row = { round, walk: name, steps: `${done}/${steps.length}`, checks: `${checks - failed.length - known.filter((one) => !one.endsWith("Rove opened itself in the preview")).length}/${steps.reduce((sum, [, n]) => sum + n, 0)}`, starts: `${starts}/${asked}`, known, leaves: phone.leaves().map(({ reloadToBack, backToGone, goneToStart, goneToUsable, path, stuck }) => ({ reloadToBack, backToGone, goneToStart, goneToUsable, path, stuck })), crashReports: reports.length, webContent: seen.WebContent.size, gpu: seen.GPU.size, seconds: Math.round((Date.now() - since) / 1000) }
  rows.push(row)
  console.log(`ROUND ${JSON.stringify(row)}`)
  if (!whole || failed.length || starts !== asked || phone.leaves().some((one) => one.stuck)) red++
  if (reports.length) throw new Stopped(`crash reports: ${reports.join(", ")}`)
}

async function onPurpose(): Promise<boolean> {
  const since = Date.now()
  await phone.open({})
  await phone.run(async (id, h) => void (await h.find(`[data-row='${id}']`)), A)
  const pids = processes().WebContent
  const lines = spawnSync("ps", ["-axww", "-o", "pid=,ppid=,command="], { encoding: "utf8" }).stdout.split("\n").filter((one) => /launchd_sim|WebKit\.(WebContent|GPU)|MobileSafari/.test(one))
  console.log(`PROCESSES ${JSON.stringify(processes())}\n${lines.map((one) => one.slice(0, 260)).join("\n")}`)
  picture(join(OUT, "before-crash.png"))
  for (const pid of pids)
    try {
      process.kill(pid, "SIGSEGV")
      killed.add(pid)
    } catch (err) {
      console.log(`  ${pid} was gone already: ${err}`)
    }
  const again = await phone.startsAgain(20_000)
  let reports: string[] = []
  for (let i = 0; i < 60 && !reports.length; i++, await Bun.sleep(1000)) reports = crashReports(since, true)
  console.log(`ON PURPOSE ${JSON.stringify({ killed: killed.size, started: phone.counts(), again, reports: reports.map((one) => one.split("/").at(-1)) })}`)
  closeSafari()
  return killed.size > 0 && again && reports.length > 0
}

const plain = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("<!doctype html><html><head><title>plain</title></head><body><p>plain</p></body></html>", { headers: { "content-type": "text/html" } }) })

async function plainReloads(times: number, withHistory: boolean): Promise<void> {
  const other = phoneOn(`http://127.0.0.1:${plain.port}/`, join(OUT, "trace-plain.txt"))
  const extra: string[] = []
  let made = 0
  try {
    await other.open({})
    for (let i = 1; i <= times; i++)
      try {
        if (withHistory) await other.run(() => [1, 2].forEach((n) => history.pushState({ n }, "")))
        await other.reload()
        made++
        if (withHistory) await other.run(() => void setTimeout(() => history.go(-1), 120))
        if (await other.startsAgain(2000)) other.guard()
      } catch (err) {
        extra.push(`${i}: ${err instanceof Error ? err.message : err}`)
        other.forget()
      }
  } finally {
    console.log(`PLAIN PAGE ${JSON.stringify({ withHistory, reloads: `${made}/${times}`, wrong: extra.length, extra })}`)
    closeSafari()
    other.stop()
  }
}

async function close(): Promise<void> {
  plain.stop(true)
  phone.stop()
  await stopBridge(bridge)
  stopHome(home)
  hop.close()
  site.stop(true)
  elsewhere.stop(true)
  try {
    stopPhone()
  } catch (err) {
    console.log(String(err))
  }
}
process.once("SIGTERM", () => void close().finally(() => process.exit(1)))

async function warmUp(): Promise<void> {
  const at = Date.now()
  const got = await phone.open(filesFirst(A)).then(() => enter(phone, A, "[data-docs]")).then(() => "ready", (err) => `not ready: ${err.message}`)
  const has = await phone.run(() => ["navigation", "trustedTypes"].filter((one) => one in window).join(" ")).catch(() => "unknown")
  console.log(`WARM UP, not counted: ${got} after ${Math.round((Date.now() - at) / 1000)} s, this Safari has: ${has || "neither navigation nor trustedTypes"}`)
  picture(join(OUT, "warm-up.png"))
  phone.forget()
}

let proven = false
const first = process.env.PHONE_PROOF === "first"
const debug = process.env.PHONE_GO_ON === "1"
try {
  if (process.env.PHONE_PLAIN === "1") {
    for (const withHistory of [false, true]) await plainReloads(20, withHistory).catch((err) => console.log(`PLAIN PAGE did not finish: ${err}`))
  }
  if (first) {
    proven = await onPurpose().catch((err) => (console.log(`ON PURPOSE did not finish: ${err}`), false))
    phone.forget()
  }
  const minutes = Number(process.env.PHONE_MINUTES ?? 1000) * 60_000
  await warmUp()
  const longest: Record<string, number> = { docs: 200_000, "browser-place": 300_000 }
  for (let round = 1; round <= ROUNDS; round++)
    for (const name of ORDER) {
      const at = Date.now()
      if (at - began + (longest[name] ?? 0) > minutes) {
        console.log(`NO TIME LEFT for ${round} ${name}`)
        continue
      }
      if (ONLY && ONLY !== name) continue
      try {
        await walk(round, name)
      } catch (err) {
        if (!debug || !(err instanceof Stopped)) throw err
        red++
        stopped = err.message
        console.log(`STOPPED ${round} ${name}, going on because this is a debug run: ${stopped}`)
        picture(join(OUT, `stopped-${round}-${name}.png`))
      }
      longest[name] = Math.max(longest[name] ?? 0, Date.now() - at)
    }
  if (!first && process.env.PHONE_PROOF !== "0") proven = await onPurpose()
} catch (err) {
  stopped = err instanceof Error ? err.message : String(err)
  console.log(`STOPPED ${stopped}`)
  try {
    picture(join(OUT, "stopped.png"))
  } catch {}
}
if (process.env.PHONE_ID !== "try") await Bun.sleep(45_000)
const late = crashReports(began)
console.log(`CRASH REPORTS in the whole run, without the one on purpose: ${late.length} ${late.join(" ")}`)
if (late.length) red++
await close()
const names = (ORDER as string[]).filter((name) => !ONLY || ONLY === name)
const enough = rows.length === ROUNDS * names.length
console.log(`ALL ${JSON.stringify({ device, commit: process.env.PHONE_COMMIT, rounds: ROUNDS, rows: rows.length, enough, red, proven, stopped })}`)
process.exit(enough && !red && !stopped && (proven || process.env.PHONE_PROOF === "0") ? 0 : 1)
