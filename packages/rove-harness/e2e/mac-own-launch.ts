import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { spawnDetachedDaemon } from "../../rove-daemon/src/client/detached-spawn.ts"
import { expect } from "./steps.ts"

const { values } = parseArgs({ options: { "no-gui": { type: "boolean", default: false } } })
const domain = `gui/${process.getuid?.()}`
const hasGui = spawnSync("/bin/launchctl", ["print", domain]).status === 0
expect(hasGui, `${domain} ${values["no-gui"] ? "must not" : "must"} exist for this walk`).toBe(!values["no-gui"])

const root = mkdtempSync("/private/tmp/rove-own-launch-")
process.env.TMPDIR = root
const SECRET = "not-a-real-secret"
const bun = process.execPath

async function start(name: string, command: string, launcher: string): Promise<{ started: boolean; log: string }> {
  const out = join(root, `${name}.out`)
  const logPath = join(root, `${name}.log`)
  const env = { PATH: "/usr/bin:/bin", SECRET, OUT: out, XPC_SERVICE_NAME: "application.left.over" }
  process.execPath = launcher
  spawnDetachedDaemon(command, ["-c", 'echo "$SECRET" > "$OUT"'], env, logPath)
  process.execPath = bun
  const onDisk = readdirSync(root).filter((one) => one.startsWith("rove-launch-")).flatMap((one) => readdirSync(join(root, one)))
  expect(onDisk.filter((one) => one !== "answer"), `${name}: no environment on disk after launchd took the job`).toEqual([])
  for (const end = Date.now() + 8_000; Date.now() < end; await Bun.sleep(50))
    if (existsSync(out) && !readdirSync(root).some((one) => one.startsWith("rove-launch-"))) break
  expect(readdirSync(root).filter((one) => one.startsWith("rove-launch-")), `${name}: the folder is gone`).toEqual([])
  return {
    started: existsSync(out) && readFileSync(out, "utf8").trim() === SECRET,
    log: existsSync(logPath) ? readFileSync(logPath, "utf8") : "",
  }
}

try {
  const plain = await start("plain", "/bin/sh", bun)
  console.log(`plain: ${plain.log.trim() || "through launchd"}`)
  expect(plain.started).toBe(true)
  if (values["no-gui"]) expect(plain.log).toContain("launchd did not start it")
  else {
    expect(plain.log).toBe("")
    for (const [name, launcher] of [["runtime-gone", join(root, "gone")], ["launcher-dies", "/usr/bin/false"]] as const) {
      const { started, log } = await start(name, "/bin/sh", launcher)
      console.log(`${name}: ${log.trim()}`)
      expect(log).toContain("did not answer")
      expect(started, `${name}: started directly instead`).toBe(true)
    }
    const missing = await start("command-gone", join(root, "gone"), bun)
    console.log(`command-gone: ${missing.log.trim()}`)
    expect(missing.log).toMatch(/launchd did not start it \(.*ENOENT/)
    expect(missing.log).toContain("could not start it directly either")
  }
  const jobs = spawnSync("/bin/launchctl", ["print", domain], { encoding: "utf8" }).stdout
  expect(jobs.includes("run.rove.launch."), "no job is left in launchd").toBe(false)
} finally {
  rmSync(root, { recursive: true, force: true })
}
