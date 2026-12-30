import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { expect } from "./steps.ts"
import { published, stamped } from "./versions/cores.ts"
import { World, alive, until } from "./versions/world.ts"

if (!process.env.GITHUB_ACTIONS) throw new Error("this walk installs login services: it runs on a GitHub machine only")
const LINUX = process.platform === "linux"
const CORES = mkdtempSync(join(tmpdir(), "rove-cores-"))
const HOME = homedir()
const w = new World(LINUX ? { XDG_RUNTIME_DIR: `/run/user/${process.getuid?.()}` } : {}, HOME)
const run = (command: string, ...args: string[]) => execFileSync(command, args, { env: w.env, encoding: "utf8" }).trim()
const domain = `gui/${process.getuid?.()}`
const place = (name: string) =>
  LINUX ? join(HOME, ".config/systemd/user", `${name === "daemon" ? "rove" : "rove-web"}.service`) : join(HOME, "Library/LaunchAgents", `run.rove.${name}.plist`)

function boot(name: "daemon" | "web"): void {
  if (LINUX) return void run("systemctl", "--user", "restart", name === "daemon" ? "rove.service" : "rove-web.service")
  try {
    run("launchctl", "bootout", `${domain}/run.rove.${name}`)
  } catch {}
  run("launchctl", "bootstrap", domain, place(name))
}

const old = published(CORES, "0.9.357")
const older = stamped(CORES, "0.9.899")
const now = stamped(CORES, "0.9.901")
const version = () => w.daemon(now)?.version

try {
  mkdirSync(w.state, { recursive: true })
  console.log(w.cli(old, ["daemon", "autostart", "on"]))
  boot("daemon")
  await until("the login service's daemon", () => version() === "0.9.357")
  const client = new RoveDaemonClient(w.daemon(now)?.socketPath ?? "")
  const file = join(w.root, "one.pid")
  await Bun.write(join(w.root, "one.sh"), `echo $$ > ${file}\nwhile :; do sleep 1; done\n`)
  await client.request("api.invoke", { verb: "add", params: { repo: w.project, command: `sh ${join(w.root, "one.sh")}`, start: true } })
  client.close()
  const session = await until("a session the daemon itself started", () => existsSync(file) && Number.parseInt(readFileSync(file, "utf8"), 10))
  const pty = w.pid("pty") ?? 0
  if (LINUX) console.log(`the PTY host's unit: ${readFileSync(`/proc/${pty}/cgroup`, "utf8").trim()}`)

  const window = await w.open(now)
  expect(version(), "a newer window takes the service's daemon").toBe("0.9.901")
  expect(readFileSync(place("daemon"), "utf8")).toContain(now.dir)
  expect(alive(session), "the session's process is the same one").toBe(true)
  expect(w.pid("pty")).toBe(pty)
  if (LINUX) expect(Number(run("systemctl", "--user", "show", "-p", "MainPID", "--value", "rove.service"))).toBe(w.pid("daemon"))

  await window.close()
  w.cli(now, ["daemon", "stop"])
  boot("daemon")
  await until("the next login to start the new version", () => version() === "0.9.901")
  expect(alive(session)).toBe(true)

  console.log(w.cli(older, ["daemon", "autostart", "on"]))
  expect(readFileSync(place("daemon"), "utf8")).toContain(older.dir)
  w.cli(now, ["daemon", "stop"])
  boot("daemon")
  await until("an older Rove's service to start the newest", () => version() === "0.9.901")
  expect(alive(session)).toBe(true)

  console.log(w.cli(old, ["--web", "--install", "--port", "7979", "--no-qr"]))
  const up = () => fetch("http://127.0.0.1:7979/").then((r) => r.ok, () => false)
  const serves = async (what: string, ms = 60_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(500)) if (await up()) return
    throw new Error(`never: ${what}`)
  }
  await serves("the web service")
  renameSync(old.dir, `${old.dir}.uninstalled`)
  boot("web")
  await Bun.sleep(3_000)
  expect(await up(), "its files are gone, so it does not come up").toBe(false)
  w.cli(now, ["daemon", "restart"])
  await serves("the web service on the Rove that is left")
  expect(readFileSync(place("web"), "utf8")).toContain(now.dir)
  expect(readFileSync(place("web"), "utf8"), "its own flags stay").toContain("7979")
  expect(alive(session)).toBe(true)
  expect(w.pid("pty")).toBe(pty)

  w.cli(old, ["--web", "--uninstall"])
  console.log(w.cli(older, ["--web", "--install", "--port", "7979", "--no-qr"]))
  await serves("an older Rove's web service")
  const web = Number(run("sh", "-c", "lsof -tiTCP:7979 -sTCP:LISTEN | head -n 1"))
  const runs = () => run("ps", "-ww", "-o", "command=", "-p", String(web))
  expect(runs(), "it starts on the daemon's Rove").toContain(now.dir)
  const next = stamped(CORES, "0.9.902")
  await w.open(next)
  await until("the web service to follow while it runs, in the same process", () => runs().includes(next.dir), 60_000)
  await serves("the web service after it followed")
  expect(alive(session)).toBe(true)
  expect(w.pid("pty")).toBe(pty)
} catch (err) {
  for (const log of ["daemon.log", "client.log", "bridge/web.log"]) console.log(`--- ${log}\n${w.log(log).slice(-3000)}`)
  if (LINUX) console.log(run("journalctl", "--user", "-t", "systemd", "-t", "bun", "-n", "40", "--no-pager"))
  throw err
}
process.exit(process.exitCode ?? 0)
