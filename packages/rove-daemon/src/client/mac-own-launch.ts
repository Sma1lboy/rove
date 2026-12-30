import { spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const LAUNCHCTL = "/bin/launchctl"
const LAUNCHCTL_TIMEOUT_MS = 5_000
const LAUNCHER_WAIT_MS = 5_000
const LAUNCH_ENV = "ROVE_MAC_LAUNCH"

const LAUNCHER_JS = `
const { spawn, spawnSync } = require("node:child_process")
const { openSync, writeFileSync } = require("node:fs")
const { command, args, env, cwd, logPath, answer, service } = JSON.parse(Buffer.from(process.env.${LAUNCH_ENV}, "base64").toString())
let log = "ignore"
try { log = openSync(logPath, "a") } catch {}
const leave = (text) => {
  try { writeFileSync(answer, text) } catch {}
  spawnSync("${LAUNCHCTL}", ["bootout", service], { stdio: "ignore" })
}
try {
  const child = spawn(command, args, { env, cwd, detached: true, stdio: ["ignore", log, log] })
  child.once("error", (err) => leave(err.message))
  child.once("spawn", () => leave("started"))
  child.unref()
} catch (err) { leave(err.message) }
`

export function startedByMacApp(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): boolean {
  return platform === "darwin" && env.XPC_SERVICE_NAME?.startsWith("application.") === true
}

const xml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

function plist(label: string, argv: readonly string[], launch: string, logPath: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>${argv.map((arg) => `<string>${xml(arg)}</string>`).join("")}</array>
<key>EnvironmentVariables</key><dict><key>BUN_BE_BUN</key><string>1</string><key>${LAUNCH_ENV}</key><string>${launch}</string></dict>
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
  failed: (reason: string) => void,
  waitMs = LAUNCHER_WAIT_MS,
): void {
  const label = `run.rove.launch.${randomUUID()}`
  const domain = `gui/${process.getuid?.() ?? 0}`
  const service = `${domain}/${label}`
  let dir: string | undefined
  const fail = (reason: string) => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    failed(reason)
  }
  let answer: string
  try {
    dir = mkdtempSync(join(tmpdir(), "rove-launch-"))
    answer = join(dir, "answer")
    const { XPC_SERVICE_NAME: _app, ...free } = env
    const launch = { command, args, env: free, cwd: currentDir(), logPath, answer, service }
    const encoded = Buffer.from(JSON.stringify(launch)).toString("base64")
    const job = join(dir, "job.plist")
    writeFileSync(job, plist(label, [process.execPath, "-e", LAUNCHER_JS], encoded, logPath), { mode: 0o600 })
    const load = spawnSync(LAUNCHCTL, ["bootstrap", domain, job], { encoding: "utf8", timeout: LAUNCHCTL_TIMEOUT_MS })
    rmSync(job, { force: true })
    if (load.status !== 0) {
      fail((load.stderr || load.error?.message || `launchctl exited ${load.status ?? load.signal}`).trim())
      return
    }
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err))
    return
  }

  const deadline = Date.now() + waitMs
  const look = () => {
    let said = existsSync(answer) ? readFileSync(answer, "utf8") : ""
    if (!said && Date.now() < deadline) {
      setTimeout(look, 50)
      return
    }
    if (!said) {
      spawnSync(LAUNCHCTL, ["bootout", service], { stdio: "ignore", timeout: LAUNCHCTL_TIMEOUT_MS })
      said = existsSync(answer) ? readFileSync(answer, "utf8") : ""
    }
    if (said === "started") rmSync(dir as string, { recursive: true, force: true })
    else fail(said || `the launcher did not answer in ${waitMs} ms`)
  }
  look()
}
