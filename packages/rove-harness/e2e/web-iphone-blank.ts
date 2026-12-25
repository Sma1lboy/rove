import { spawnSync } from "node:child_process"
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { PREFIX, claim, release } from "./away/cleanup.ts"
import { api, seedHome, stopHome } from "./tour/seed.ts"
import { startBridge, stopBridge } from "./tour/shoot.ts"

const REPO = resolve(import.meta.dirname, "../../..")
const OUT = "/tmp/iphone-blank"
const ID = process.env.PHONE_ID as string
const SAFARI = "com.apple.mobilesafari"
const sim = (...args: string[]) => {
  const got = spawnSync("xcrun", ["simctl", ...args], { encoding: "utf8", timeout: 240_000 })
  console.log(`simctl ${args[0]} ${got.status} ${(got.stderr ?? "").trim().slice(0, 200)}`)
}
await mkdir(OUT, { recursive: true })
const root = await mkdtemp(join(tmpdir(), PREFIX))
claim(root)
const roveDir = join(REPO, "packages/rove")
const { version } = JSON.parse(await readFile(join(roveDir, "package.json"), "utf8"))
const home = await seedHome("full", root, roveDir, version)
const task = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks.find((t) => t.title === "Fix login redirect loop")?.id as string
const bridge = await startBridge(home)
const script = join(root, "lines")
await writeFile(script, `clear\n${Array.from({ length: 12 }, (_, i) => `echo 'line ${i} of the terminal'`).join("\n")}\n`)
await chmod(script, 0o755)
try {
  console.log(JSON.stringify(api(home, ["send", "--task-id", task, "--plain", "--prompt", script])).slice(0, 300))
} catch (err) {
  console.log("send", String(err).slice(0, 300))
}
sim("bootstatus", ID, "-b")
const { origin, hash } = new URL(bridge.url)
const shot = (name: string) => sim("io", ID, "screenshot", join(OUT, `${name}.png`))
for (const engine of ["ghostty", "xterm"]) {
  const open = `${origin}/?term=${engine}&task=${task}${hash}`
  sim("terminate", ID, SAFARI)
  sim("openurl", ID, open)
  await Bun.sleep(25_000)
  shot(`${engine}-1-opened`)
  await Bun.sleep(8000)
  shot(`${engine}-2-later`)
  sim("launch", ID, "com.apple.Preferences")
  await Bun.sleep(20_000)
  sim("launch", ID, SAFARI)
  await Bun.sleep(6000)
  shot(`${engine}-3-back-from-another-app`)
  sim("terminate", ID, SAFARI)
  await Bun.sleep(2000)
  sim("launch", ID, SAFARI)
  await Bun.sleep(15_000)
  shot(`${engine}-4-safari-restarted`)
}
await stopBridge(bridge)
stopHome(home)
await release(root, false)
process.exit(0)
