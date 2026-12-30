import { type ChildProcess, type StdioOptions, spawn } from "node:child_process"
import { appendFileSync, closeSync, mkdirSync, openSync } from "node:fs"
import { dirname } from "node:path"
import { defaultDaemonSocketPath, defaultPtyHostSocketPath } from "../daemon/infra/paths.ts"
import { ptyJobLaunch, withoutPtyJob } from "../daemon/pty/win-pty-job.ts"
import { RoveDaemonClient } from "./index.ts"
import { launchOutsideMacApp, startedByMacApp } from "./mac-own-launch.ts"
import { spawnWindowsDetached } from "./win-detached-launch.ts"

const ESCAPE_REQUEST_TIMEOUT_MS = 5_000

function appendLaunchLog(logPath: string, line: string): void {
  try {
    appendFileSync(logPath, `[${new Date().toISOString()}] rove: ${line}\n`)
  } catch {}
}

async function launchViaPtyHost(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  logPath: string,
  socketPath: string,
): Promise<void> {
  const client = new RoveDaemonClient(socketPath)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      client.request("spawn.detached", { command, args: [...args], env, logPath }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timed out")), ESCAPE_REQUEST_TIMEOUT_MS)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
    client.close()
  }
}

export function detachOptions(
  platform: NodeJS.Platform = process.platform,
): { windowsHide: true } | { detached: true } {
  return platform === "win32" ? { windowsHide: true } : { detached: true }
}

export function spawnDetachedDaemon(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  logPath: string,
  platform: NodeJS.Platform = process.platform,
): void {
  try {
    mkdirSync(dirname(logPath), { recursive: true })
  } catch {}
  if (platform === "win32") {
    if (ptyJobLaunch(env, defaultDaemonSocketPath())?.mode === "escape") {
      const free = withoutPtyJob(env)
      launchViaPtyHost(command, args, free, logPath, defaultPtyHostSocketPath()).catch((err: Error) => {
        appendLaunchLog(logPath, `PTY host could not launch outside the tab (${err.message}) — it ends with the tab`)
        launchWindowsDetached(command, args, free, logPath, platform)
      })
      return
    }
    launchWindowsDetached(command, args, env, logPath, platform)
    return
  }
  if (startedByMacApp(env, platform)) {
    launchOutsideMacApp(command, args, env, logPath, (reason) => {
      appendLaunchLog(logPath, `launchd did not start it (${reason}) — starting directly; it ends with a moved app`)
      const lost = (err: Error) => appendLaunchLog(logPath, `could not start it directly either: ${err.message}`)
      try {
        spawnDirect(command, args, env, logPath, platform).on("error", lost)
      } catch (err) {
        lost(err as Error)
      }
    })
    return
  }
  spawnDirect(command, args, env, logPath, platform)
}

function launchWindowsDetached(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  logPath: string,
  platform: NodeJS.Platform,
): void {
  const launcher = spawnWindowsDetached(command, args, env, logPath)
  const fallback = (reason: string) => {
    appendLaunchLog(
      logPath,
      `detached launcher ${reason} — spawning directly; this process will not outlive its parent`,
    )
    spawnDirect(command, args, env, logPath, platform)
  }
  launcher.once("error", (err) => fallback(`could not start (${err.message})`))
  launcher.once("exit", (code, signal) => {
    if (code !== 0) fallback(`exited ${code ?? signal}`)
  })
}

function spawnDirect(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  logPath: string,
  platform: NodeJS.Platform,
): ChildProcess {
  let stdio: StdioOptions = "ignore"
  let logFd: number | undefined
  try {
    mkdirSync(dirname(logPath), { recursive: true })
    logFd = openSync(logPath, "a")
    stdio = ["ignore", logFd, logFd]
  } catch {
    stdio = "ignore"
  }
  const child = spawn(command, [...args], { ...detachOptions(platform), stdio, env })
  child.unref()
  if (logFd !== undefined) {
    try {
      closeSync(logFd)
    } catch {}
  }
  return child
}
