import { mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { type BrowserContext, webkit } from "@playwright/test"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { WIDE, openEditor, until, utf8 } from "./files/edge-page.ts"
import { type Home, api, rove, seedHome, stopHome, worktree } from "./tour/seed.ts"
import { type Bridge, startBridge, stopBridge } from "./tour/shoot.ts"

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

const WORDS = [" two", " three", " four"]
const first = (err: unknown) => String(err).split("\n")[0]?.slice(0, 150) ?? ""

async function scene(side: Side, how: "blocking" | "free", n: number): Promise<string> {
  const began = Date.now()
  const note = (s: string) => console.log(`    ${side.name} ${how} ${n} ${String(Date.now() - began).padStart(6)} ${new Date().toISOString().slice(11, 23)} ${s}`)
  const path = join(side.dir, `daemon-${how}-${n}.txt`)
  await writeFile(path, "one")
  const browser = await webkit.launch()
  let crashed = false
  const run = async (): Promise<string> => {
    const context: BrowserContext = await browser.newContext(WIDE)
    await context.addInitScript(() => {
      if (window !== window.top) return
      let last = Date.now()
      setInterval(() => { const now = Date.now(); if (now - last > 1500) console.log(`@froze ${now - last} ms`); last = now }, 250)
    })
    context.on("page", (p) => {
      p.on("crash", () => { crashed = true; note("the page CRASHED") })
      p.on("console", (m) => { if (m.text().startsWith("@")) note(`page ${m.text()}`) })
    })
    const one = await openEditor(context, side.at, path)
    note("the editor is there")
    let took = -1
    const restart = async () => {
      const from = Date.now()
      note("daemon restart begins")
      const args = ["--conditions=browser", join(side.home.roveDir, "src/cli/rove.ts"), "daemon", "restart"]
      if (how === "blocking") rove(side.home, ["daemon", "restart"])
      else {
        const code = await Bun.spawn(["bun", ...args], { cwd: side.home.roveDir, env: side.home.env, stdout: "ignore", stderr: "ignore" }).exited
        if (code) note(`daemon restart left with ${code}`)
      }
      took = Date.now() - from
      note(`daemon restart done after ${took} ms`)
    }
    const restarted = new Promise<void>((done) => setTimeout(() => void restart().catch((err) => note(`daemon restart broke: ${first(err)}`)).then(done), 50))
    let failed = ""
    for (const word of WORDS) {
      const ok = await one.type(word).then(() => true, (err) => { failed ||= `${word.trim()}: ${first(err)}`; note(`typing${word} broke: ${first(err)}`); return false })
      if (ok) note(`typed${word}`)
      await Bun.sleep(500)
    }
    await within(restarted, 120_000, undefined)
    const shown = await within(one.text().catch((err) => `could not look: ${first(err)}`), 16_000, "could not look: no answer in 16 s")
    const entered = WORDS.filter((word) => shown.includes(word.trim()))
    note(`in the editor: ${JSON.stringify(shown)}, load ${Bun.spawnSync(["cat", "/proc/loadavg"]).stdout.toString().trim()}`)
    const saved = await until(async () => (await utf8(path)) === shown, 40_000)
    const disk = (await utf8(path)) ?? ""
    note(`on disk: ${JSON.stringify(disk)}, same as the editor: ${saved}`)
    const crash = kernelSince(began)
    for (const l of crash) note(`kernel ${l}`)
    let back = ""
    if (!saved) {
      await within(one.page.close().catch(() => {}), 5000, undefined)
      const again = await openEditor(context, side.at, path).catch((err) => { note(`opening again broke: ${first(err)}`); return null })
      if (again) { await Bun.sleep(5000); back = await again.text().catch(() => "") }
      note(`opened again: ${JSON.stringify(back)}, on disk ${JSON.stringify(await utf8(path))}`)
    }
    const look = shown.startsWith("could not look")
    const gone = entered.filter((word) => !disk.includes(word.trim()) && !back.includes(word.trim()))
    const walk = failed ? `the walk would be RED (${failed})` : saved && disk === `one${WORDS.join("")}` ? "the walk would be green" : "the walk would be RED (text)"
    const text = look ? `editor not readable, disk ${JSON.stringify(disk)}` : gone.length ? `LOST${gone.join("")}` : `nothing lost, ${entered.length} of 3 words got in`
    return `${walk}; ${text}; restart took ${took} ms; page crashed: ${crashed}`
  }
  const end = await within(run().catch((err) => `NOT COUNTED: ${first(err)}, page crashed: ${crashed}`), 200_000, "NOT COUNTED: no end in 200 s")
  await within(browser.close().catch(() => {}), 15_000, undefined)
  await until(() => Bun.spawnSync(["pgrep", "-f", "systemd-coredump"]).stdout.toString().trim() === "", 60_000)
  console.log(`ROUND ${side.name} ${how} ${n}: ${end}`)
  return end
}

const [roundsText = "5", oldTree = ""] = process.argv.slice(2)
const sides = [await stand("candidate", resolve(import.meta.dirname, "../../.."))]
if (oldTree) sides.push(await stand("v0.9.347", oldTree))
for (let n = 1; n <= Number(roundsText); n++)
  for (const side of n % 2 ? sides : [...sides].reverse()) for (const how of ["blocking", "free"] as const) await scene(side, how, n)
for (const side of sides) {
  await stopBridge(side.bridge)
  stopHome(side.home)
  await release(side.root, false)
}
process.exit(0)
