import { spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const LAUNCHCTL = "/bin/launchctl"
const LAUNCHCTL_TIMEOUT_MS = 5_000

const LAUNCHER_JS = `
const { spawn, spawnSync } = require("node:child_process")
const { closeSync, openSync, readFileSync, rmSync } = require("node:fs")
const { join } = require("node:path")
const [dir, service] = process.argv.slice(-2)
const { command, args, env, cwd, logPath } = JSON.parse(readFileSync(join(dir, "launch.json"), "utf8"))
rmSync(dir, { recursive: true, force: true })
let log = "ignore"
try { log = openSync(logPath, "a") } catch {}
const child = spawn(command, args, { env, cwd, detached: true, stdio: ["ignore", log, log] })
child.once("error", (err) => { console.error("rove: launchd launch failed: " + err.message); leave() })
child.once("spawn", leave)
child.unref()
function leave() { spawnSync("${LAUNCHCTL}", ["bootout", service], { stdio: "ignore" }) }
`

export function startedByMacApp(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): boolean {
  return platform === "darwin" && env.XPC_SERVICE_NAME?.startsWith("application.") === true
}

const xml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

function plist(label: string, argv: readonly string[], logPath: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>${argv.map((arg) => `<string>${xml(arg)}</string>`).join("")}</array>
<key>EnvironmentVariables</key><dict><key>BUN_BE_BUN</key><string>1</string></dict>
<key>RunAtLoad</key><true/>
<key>ProcessType</key><string>Interactive</string>
<key>StandardErrorPath</key><string>${xml(logPath)}</string>
</dict></plist>
`
}

function currentDir(): string {
  try {
    return process.cwd()
  } catch {
    return "/"
  }
}

export function launchOutsideMacApp(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  logPath: string,
): string | null {
  let dir: string | undefined
  try {
    dir = mkdtempSync(join(tmpdir(), "rove-launch-"))
    const { XPC_SERVICE_NAME: _app, ...free } = env
    const launch = { command, args, env: free, cwd: currentDir(), logPath }
    writeFileSync(join(dir, "launch.json"), JSON.stringify(launch), { mode: 0o600 })
    const label = `run.rove.launch.${randomUUID()}`
    const domain = `gui/${process.getuid?.() ?? 0}`
    const job = join(dir, "job.plist")
    writeFileSync(job, plist(label, [process.execPath, "-e", LAUNCHER_JS, dir, `${domain}/${label}`], logPath))
    const load = spawnSync(LAUNCHCTL, ["bootstrap", domain, job], { encoding: "utf8", timeout: LAUNCHCTL_TIMEOUT_MS })
    if (load.status === 0) return null
    rmSync(dir, { recursive: true, force: true })
    return (load.stderr || load.error?.message || `launchctl exited ${load.status ?? load.signal}`).trim()
  } catch (err) {
    if (dir) rmSync(dir, { recursive: true, force: true })
    return err instanceof Error ? err.message : String(err)
  }
}
