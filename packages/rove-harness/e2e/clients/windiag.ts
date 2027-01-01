import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { windowsDetachedLauncherArgs, windowsPowershellPath } from "../../../rove-daemon/src/client/win-detached-launch.ts"
import { BIN, HOME, ROOT, TGZ, env, install, rove, sleep, stopTree } from "./lib.ts"

const t = () => new Date().toISOString().slice(11, 23)
const say = (...a: unknown[]) => console.log(t(), ...a)
install(TGZ())
const near: Record<string, string> = { ...(process.env as Record<string, string>), PATH: `${env.PATH ?? env.Path};${process.env.PATH}` }
say("bun", process.versions.bun, "missing from my env:", Object.keys(process.env).filter((k) => !Object.keys(env).some((e) => e.toLowerCase() === k.toLowerCase()) && !/^(GITHUB|RUNNER|ACTIONS|JAVA|GO|ANDROID|CLIENTS)/.test(k)).join(" ").slice(0, 1500))
const list = (name: string, e: Record<string, string>, home: string) => {
  mkdirSync(home, { recursive: true })
  const from = Date.now()
  const r = spawnSync(`"${BIN}" api list`, { cwd: ROOT, env: { ...e, ROVE_HOME_DIR: home }, encoding: "utf8", shell: true, timeout: 120_000 })
  say(name, "list ->", r.status, `${Date.now() - from} ms`, (r.stdout + r.stderr).replace(/\s+/g, " ").slice(0, 160))
}
const look = async (name: string, home: string) => {
  const dir = join(home, ".rove")
  for (let i = 0; i < 12 && !existsSync(join(dir, "daemon.log")); i++) await sleep(5000)
  say(name, "log:", existsSync(join(dir, "daemon.log")) ? readFileSync(join(dir, "daemon.log"), "utf8").slice(0, 900) : "none after 60 s more", "pid", existsSync(join(dir, "daemon.pid")) && readFileSync(join(dir, "daemon.pid"), "utf8").trim())
}
say("foreground start")
const fore = spawn(`"${BIN}" daemon start`, { cwd: ROOT, env: { ...env, ROVE_HOME_DIR: join(ROOT, "h0") }, shell: true })
fore.stdout?.on("data", (d) => say("  fore:", String(d).trim().slice(0, 300)))
fore.stderr?.on("data", (d) => say("  fore!", String(d).trim().slice(0, 300)))
await sleep(20_000)
stopTree(fore)
for (const [name, e] of [["my env", env], ["the runner's own env", near]] as const)
  for (const n of [1, 2]) {
    const home = join(ROOT, `h-${name.replace(/\W/g, "")}-${n}`)
    list(`${name} ${n}`, e, home)
    await look(`${name} ${n}`, home)
    list(`${name} ${n} again`, e, home)
    spawnSync(`"${BIN}" daemon stop`, { cwd: ROOT, env: { ...e, ROVE_HOME_DIR: home }, shell: true })
  }
for (const [name, e] of [["my env", env], ["own env", near], ["my env", env], ["own env", near]] as const) {
  const log = join(ROOT, `launch-${Date.now()}.txt`)
  const from = Date.now()
  const r = spawnSync(windowsPowershellPath(e), windowsDetachedLauncherArgs(), { env: { ...e, ROVE_LAUNCH_CMD: "cmd.exe /c echo launched", ROVE_LAUNCH_LOG: log }, encoding: "utf8", timeout: 120_000 })
  await sleep(1500)
  say(name, "launcher alone ->", r.status, `${Date.now() - from - 1500} ms`, `${r.stdout} ${r.stderr}`.replace(/\s+/g, " ").slice(0, 500), "log:", existsSync(log) && readFileSync(log, "utf8").trim())
}
writeFileSync(join(HOME, "done"), "")
process.exit(0)
