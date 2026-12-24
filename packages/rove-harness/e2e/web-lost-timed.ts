import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type Browser, type BrowserContext, type Page, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { dumpingNow, pageProcesses } from "./crash/why-stuck.ts"
import { WIDE, bytes, openEditor, until } from "./files/edge-page.ts"
import { pickEncoding } from "./files/large.ts"
import { type Home, api, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

const [roundsText = "2", oldTree = ""] = process.argv.slice(2)
const rounds = Number(roundsText)
const CHARS = 3_700_000
const REOPEN_MS = 180_000
const KINDS = [
  { name: "UTF-8 with a mark and CRLF", id: "utf8", start: "\xef\xbb\xbf", words: "\xe5\x9f\x8e", pick: "" },
  { name: "GB18030 and CRLF", id: "gb", start: "", words: "\xb3\xc7\xca\xd0", pick: "GBK / GB18030" },
]
type Kind = (typeof KINDS)[number]
const textOf = (kind: Kind) => {
  const one = (i: number) => `line ${String(i).padStart(6, "0")} ${kind.words} and enough other words to fill it\r\n`
  return kind.start + Array.from({ length: Math.floor(CHARS / one(0).length) }, (_, i) => one(i)).join("")
}

interface Side { readonly name: string; readonly home: Home; readonly bridge: Bridge; readonly root: string; readonly dir: string; readonly at: { url: string; task: string; other: string } }

async function stand(name: string, tree: string): Promise<Side> {
  const root = await mkdtemp(join(tmpdir(), PREFIX))
  claim(root)
  const roveDir = join(tree, "packages/rove")
  const version = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8")).version as string
  const home = await seedHome("full", root, roveDir, version)
  const { tasks } = api(home, ["list"]) as { tasks: { id: string; title: string }[] }
  const idOf = (title: string) => tasks.find((one) => one.title === title)?.id as string
  const task = idOf("Dark mode for settings page")
  const dir = await worktree(home, task)
  const bridge = await startBridge(home)
  console.log(`SIDE ${name}: rove ${version} from ${tree}`)
  return { name, home, bridge, root, dir, at: { url: bridge.url, task, other: idOf("Fix login redirect loop") } }
}

const within = <T,>(work: Promise<T>, ms: number, otherwise: T): Promise<T> => Promise.race([work, Bun.sleep(ms).then(() => otherwise)])
const kernelSince = (from: number) => {
  const out = Bun.spawnSync(["sudo", "journalctl", "-k", "-o", "short-iso-precise", "--since", `@${Math.floor(from / 1000)}`]).stdout.toString()
  return out.split("\n").filter((l) => /segfault|trap invalid|general protection/.test(l)).map((l) => l.replace(/ ip .*/, "").slice(0, 150))
}
const isAlive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const drafts = (page: Page) =>
  within(page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("rove.web.textDraft ")).map((k) => `${localStorage.getItem(k)?.length} chars`).join(", ") || "no draft").catch((err) => `could not look: ${String(err).split("\n")[0]}`), 10_000, "could not look: no answer in 10 s")

async function scene(side: Side, browser: Browser, kind: Kind, n: number, opening: <T>(work: () => Promise<T>) => Promise<T>): Promise<string> {
  const lines: string[] = []
  const began = Date.now()
  const note = (s: string) => {
    const line = `    ${String(Date.now() - began).padStart(6)} ${new Date().toISOString().slice(11, 23)} ${s}`
    lines.push(line)
    console.log(`LIVE ${side.name} ${n} ${kind.id} ${line}`)
  }
  const crashes: number[] = []
  let context: BrowserContext | undefined
  const run = async (): Promise<string> => {
    const path = join(side.dir, `lost-${kind.id}-${n}.txt`)
    await writeFile(path, "soon")
    const before = textOf(kind)
    const made = await browser.newContext(WIDE)
    context = made
    made.on("page", (p) => p.on("crash", () => { crashes.push(Date.now()); note("a page CRASHED") }))
    const [editor, pids] = await opening(async () => {
      const had = new Set(pageProcesses())
      const one = await openEditor(made, side.at, path)
      return [one, pageProcesses().filter((pid) => !had.has(pid))] as const
    })
    note(`page process ${pids.join(" ")}`)
    await writeFile(path, Buffer.from(before, "latin1"))
    if (kind.pick) await pickEncoding(editor.page, kind.pick)
    if (!(await editor.shows("line 000000", 40_000))) return "NOT COUNTED: the file did not open"
    note("the file is open")
    const dropped = editor.loseSaveAnswers(true)
    await editor.type("!")
    const saved = `${before}!`
    if (!(await until(async () => (await bytes(path)) === saved, 40_000))) return "NOT COUNTED: the save did not reach the disk"
    note("the save is on disk")
    if (!(await until(() => dropped() === 1))) return "NOT COUNTED: the answer was not lost"
    note("its answer is lost")
    await editor.type(" two", "Home")
    const typed = Date.now()
    note("typed two")
    if ((await bytes(path)) !== saved) return "NOT COUNTED: two was already on disk"
    editor.loseSaveAnswers(false)
    const told = await within(editor.page.locator("output").filter({ visible: true }).allInnerTexts().catch(() => []), 5000, ["could not look"])
    note(`the page says ${JSON.stringify([...new Set(told)].join(" | ").slice(0, 200))}`)
    note(`reloading ${Date.now() - typed} ms after typing two`)
    const age = Date.now() - typed
    let why = ""
    let asks = false
    editor.page.on("dialog", (d) => { asks ||= d.type() === "beforeunload" })
    const asked = await editor.reload().then(() => asks, (err) => { why = String(err).split("\n")[0]?.slice(0, 140) ?? ""; return null })
    note(asked === null ? `the reload broke: ${why}` : `reloaded, asked first: ${asked}`)
    const shown = asked !== null && (await editor.shows(" two", 20_000).catch((err) => { why = String(err).split("\n")[0]?.slice(0, 140) ?? ""; return false }))
    note(`two in the editor after the reload: ${shown}${why ? `, ${why}` : ""}`)
    const head = `reloaded ${age} ms after typing, asked ${asked}`
    const want = `${kind.start} two${saved.slice(kind.start.length)}`
    if (shown) {
      const kept = await until(async () => (await bytes(path)) === want, 40_000)
      return `${head}: THERE after the reload, on disk ${kept}`
    }
    note(`storage: ${await drafts(editor.page)}`)
    const answers = await within(editor.page.evaluate(() => 1).then(() => true, () => false), 5000, false)
    const dead = pids.filter((pid) => !isAlive(pid))
    const dumping = dumpingNow()
    const crashed = crashes.length > 0 || pids.some((pid) => dumping.includes(pid)) || (dead.length > 0 && !answers)
    note(`page answers: ${answers}, crash event: ${crashes.length > 0}, process gone: ${dead.join(" ") || "no"}, writing a dump: ${dumping.join(" ") || "none"}`)
    for (const l of kernelSince(typed)) note(`kernel ${l}`)
    await within(editor.page.close().catch(() => {}), 10_000, undefined)
    const until3 = Date.now() + REOPEN_MS
    let opened = false
    let there = false
    for (let i = 1; Date.now() < until3 && !opened; i++) {
      const left = until3 - Date.now()
      const again = await within(openEditor(made, side.at, path).catch((err) => { note(`opening again ${i} broke: ${String(err).split("\n")[0]?.slice(0, 140)}`); return null }), left, null)
      if (!again) continue
      const file = await again.shows("line 000000", 40_000).catch(() => false)
      if (!file) { note(`opening again ${i}: the text of the file is not shown`); await within(again.page.close().catch(() => {}), 5000, undefined); continue }
      opened = true
      there = await again.shows(" two", 20_000).catch(() => false)
      note(`opened again (${i}): two in the editor: ${there}, storage: ${await drafts(again.page)}`)
    }
    const disk = (await bytes(path)) ?? ""
    const onDisk = disk === want ? "two and the rest" : disk === saved ? "without two" : `something else, ${disk.length} bytes`
    note(`disk: ${onDisk}`)
    const how = crashed ? "the page CRASHED" : answers ? "NO crash" : "no crash seen, but the page does not answer"
    if (!opened) return `${head}: NO RESULT, ${how}, not open again in 3 min, disk ${onDisk}`
    if (there || disk === want) return `${head}: ${crashed ? "BROWSER CRASH, text there when opened again" : `NOT SHOWN after the reload, ${how}, there when opened again`}, disk ${onDisk}`
    return `${head}: LOST, ${how}, not there when opened again, disk ${onDisk}`
  }
  const end = await within(run(), 420_000, "NOT COUNTED: no end in 7 min, see the last line").catch((err) => `NOT COUNTED: ${String(err).split("\n")[0]?.slice(0, 200)}, crash event: ${crashes.length > 0}`)
  if (context) await within(context.close().catch(() => {}), 10_000, undefined)
  console.log(`ROUND ${side.name} ${n} ${kind.name}: ${end}\n${lines.join("\n")}`)
  return end.replace(/^reloaded \d+ ms after typing, /, "").replace(/, disk .*/, "").slice(0, 110)
}

const sides = [await stand("candidate", resolve(import.meta.dirname, "../../.."))]
if (oldTree) sides.push(await stand("v0.9.347", oldTree))
const tally = new Map<string, number>()
for (let n = 1; n <= rounds; n++)
  for (const side of n % 2 ? sides : [...sides].reverse()) {
    const browser = await webkit.launch()
    let before: Promise<unknown> = Promise.resolve()
    const opening = <T,>(work: () => Promise<T>): Promise<T> => {
      const mine = before.then(work, work)
      before = mine.catch(() => {})
      return mine
    }
    const ends = await Promise.all(KINDS.map(async (kind) => `${side.name} | ${kind.name} | ${await scene(side, browser, kind, n, opening)}`))
    for (const end of ends) tally.set(end, (tally.get(end) ?? 0) + 1)
    await within(browser.close().catch(() => {}), 15_000, undefined)
    const from = Date.now()
    const quiet = await until(() => Bun.spawnSync(["pgrep", "-f", "systemd-coredump"]).stdout.toString().trim() === "", 150_000)
    console.log(`BETWEEN waited ${Date.now() - from} ms for crash dumps, done: ${quiet}`)
  }
for (const [what, times] of [...tally].sort()) console.log(`TOTAL ${what} x${times}`)
for (const side of sides) {
  await stopBridge(side.bridge)
  stopHome(side.home)
  await release(side.root, false)
}
process.exit(0)
