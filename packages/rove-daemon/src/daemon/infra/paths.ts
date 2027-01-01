import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveEnv, readRoveHomeDirEnv } from "../../compat-env.ts"
import { preRenameStateDir } from "./pre-rename-runtime.ts"

function stateDirs(homeDir: string): { canonical: string; legacy: string } {
  return { canonical: join(homeDir, ROVE_STATE_DIR_BASENAME), legacy: preRenameStateDir(homeDir) }
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM"
  }
}

export function pidIsLive(pidPath: string): boolean {
  try {
    const pid = Number.parseInt(readFileSync(pidPath, "utf8").trim(), 10)
    if (!Number.isInteger(pid) || pid <= 1) return false
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function runtimePath(homeDir: string, name: string, pidName: string): string {
  const { canonical, legacy } = stateDirs(homeDir)
  const canonicalPath = join(canonical, name)
  if (pidIsLive(join(canonical, pidName))) return canonicalPath
  const legacyPath = join(legacy, name)
  if (existsSync(legacyPath) && pidIsLive(join(legacy, pidName))) return legacyPath
  return canonicalPath
}

function runtimeDataPath(homeDir: string, name: string): string {
  return join(stateDirs(homeDir).canonical, name)
}

const SOCKET_PATH_SAFETY_LIMIT = 100

export function shortHomeTag(homeDir: string): string {
  return createHash("sha1").update(homeDir).digest("hex").slice(0, 8)
}

export function fitSocketPath(naturalPath: string, homeDir: string, role: string, pidTag?: number): string {
  if (Buffer.byteLength(naturalPath, "utf8") <= SOCKET_PATH_SAFETY_LIMIT) return naturalPath
  const tag = shortHomeTag(homeDir)
  const suffix = pidTag === undefined ? "" : `-${pidTag}`
  const fallback = join(tmpdir(), `rove-${tag}-${role}${suffix}.sock`)
  if (Buffer.byteLength(fallback, "utf8") <= SOCKET_PATH_SAFETY_LIMIT) return fallback
  throw new Error(`daemon socket path exceeds ${SOCKET_PATH_SAFETY_LIMIT} bytes even after fallback: ${fallback}`)
}

export function endpointPathFor(pidPath: string): string {
  return join(dirname(pidPath), `${basename(pidPath).replace(/\.pid$/, "")}.endpoint`)
}

function liveEndpoint(pidPath: string): string | null {
  if (!pidIsLive(pidPath)) return null
  try {
    const recorded = readFileSync(endpointPathFor(pidPath), "utf8").trim()
    return recorded.length > 0 && existsSync(dirname(recorded)) ? recorded : null
  } catch {
    return null
  }
}

export function defaultDaemonSocketPath(homeDir?: string): string {
  const override = readRoveEnv("DAEMON_SOCKET_PATH")
  if (override) return override
  const explicit = homeDir ?? readRoveHomeDirEnv()
  if (explicit && explicit.length > 0) {
    return fitSocketPath(join(explicit, ROVE_STATE_DIR_BASENAME, "daemon.sock"), explicit, "daemon")
  }
  const live = liveEndpoint(defaultDaemonPidPath(homedir()))
  if (live) return live
  const runtimeDir = process.env.XDG_RUNTIME_DIR
  if (runtimeDir && runtimeDir.length > 0) {
    return fitSocketPath(join(runtimeDir, "rove.sock"), runtimeDir, "daemon")
  }
  const home = homedir()
  return fitSocketPath(join(home, ROVE_STATE_DIR_BASENAME, "daemon.sock"), home, "daemon")
}

export function resolveDaemonHomeDir(homeDir?: string): string {
  const explicit = homeDir ?? readRoveHomeDirEnv()
  return explicit && explicit.length > 0 ? explicit : homedir()
}

export const headlessLiveDir = (homeDir?: string): string =>
  join(resolveDaemonHomeDir(homeDir), ROVE_STATE_DIR_BASENAME, "headless-live")

export function defaultDaemonPidPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  const override = readRoveEnv("DAEMON_PID_PATH")
  if (override) return override
  return runtimePath(homeDir, "daemon.pid", "daemon.pid")
}

export function defaultDaemonLogPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "daemon.log")
}

export function defaultClientLogPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "client.log")
}

export function isWindowsPipePath(path: string): boolean {
  return path.startsWith("\\\\.\\pipe\\") || path.startsWith("//./pipe/")
}

export function windowsPipePath(homeDir: string, role: string): string {
  return `\\\\.\\pipe\\rove-${shortHomeTag(homeDir)}-${role}`
}

export function defaultPtyHostSocketPath(homeDir?: string, platform: NodeJS.Platform = process.platform): string {
  const override = readRoveEnv("PTY_SOCKET_PATH")
  if (override) return override
  const explicit = homeDir ?? readRoveHomeDirEnv()
  if (platform === "win32") return windowsPipePath(explicit || homedir(), "pty")
  if (explicit && explicit.length > 0) {
    return fitSocketPath(join(explicit, ROVE_STATE_DIR_BASENAME, "pty.sock"), explicit, "pty")
  }
  const live = liveEndpoint(defaultPtyHostPidPath(homedir()))
  if (live) return live
  const runtimeDir = process.env.XDG_RUNTIME_DIR
  if (runtimeDir && runtimeDir.length > 0) {
    return fitSocketPath(join(runtimeDir, "rove-pty.sock"), runtimeDir, "pty")
  }
  const home = homedir()
  return fitSocketPath(join(home, ROVE_STATE_DIR_BASENAME, "pty.sock"), home, "pty")
}

export function defaultPtyHostPidPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  const override = readRoveEnv("PTY_PID_PATH")
  if (override) return override
  return runtimePath(homeDir, "pty.pid", "pty.pid")
}

export function defaultPtyHostLogPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "pty.log")
}

export function defaultPtyExitsPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return runtimeDataPath(homeDir, "pty-exits.json")
}

export function defaultDeliveriesPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "deliveries.json")
}

export function defaultOpenTurnsPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "open-turns.json")
}

export function defaultAutoContinuePath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "auto-continue.json")
}

export function defaultPromptQueuePath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "prompt-queue.json")
}

export function defaultParticipantsPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "participants.json")
}

export function defaultDispatchesPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "dispatches.json")
}

export function defaultFarArchivesPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "far-archives.json")
}

export function defaultRepoIdsPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "repo-ids.json")
}

export function defaultRowTokensPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "row-tokens.json")
}

export function defaultWebTokenPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return runtimeDataPath(homeDir, "web-token")
}

export function defaultTasksIndexPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return runtimeDataPath(homeDir, "tasks.json")
}

export function defaultPtyFreezeDir(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return runtimeDataPath(homeDir, "pty-sessions")
}

export function defaultDeliveryLockDir(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return runtimeDataPath(homeDir, "delivery-locks")
}

export function defaultSentOnceDir(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return runtimeDataPath(homeDir, "sent-once")
}

export function defaultWorkflowRunsDir(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "workflows", "runs")
}

export function defaultDesktopBrowserSocketPath(
  homeDir?: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const override = readRoveEnv("DESKTOP_BROWSER_SOCKET_PATH")
  if (override) return override
  const base = homeDir ?? readRoveHomeDirEnv() ?? homedir()
  if (platform === "win32") return windowsPipePath(base, "desktop-browser")
  return fitSocketPath(join(base, ROVE_STATE_DIR_BASENAME, "desktop-browser.sock"), base, "desktop-browser")
}
