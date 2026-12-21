import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { stopDaemonProcess } from "@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import {
  assertFixtureIsolation,
  buildFixtureEnv,
  CLAUDE_MARKERS,
  fixtureAuthHeaders,
  fixturePaths,
  fixturePortBase,
  type FixturePaths,
  type FixturePorts,
} from "../../rove/scripts/fixture-core.ts"

export { fixtureAuthHeaders }

const REPO_ROOT = resolve(import.meta.dirname, "../../..")
export const ROVE_DIR: string = join(REPO_ROOT, "packages", "rove")
export const HERO_CLI: string = join(ROVE_DIR, "dist", "cli", "rove.js")

export const HERO_PORT_BASE = Number.parseInt(process.env.HERO_PORT_BASE ?? "5323", 10)
const PORTS: FixturePorts = fixturePortBase(HERO_PORT_BASE)
export const HERO_WEB_PORT = PORTS.webPort!
export const HERO_PTY_PORT = PORTS.ptyPort!

export const HERO_ROOT: string = process.env.HERO_ROOT ? resolve(process.env.HERO_ROOT) : join(REPO_ROOT, ".scratch", "hero")
const PATHS: FixturePaths = fixturePaths(HERO_ROOT, "orbit-sdk")
export const HERO_HOME: string = PATHS.home
export const HERO_CONFIG: string = PATHS.configDir
export const HERO_DAEMON_SOCKET: string = PATHS.daemonSocket
export const HERO_PTY_SOCKET: string = PATHS.ptySocket
export const HERO_REPO: string = PATHS.repo

export const assertHeroIsolation = (): void => assertFixtureIsolation(HERO_HOME, HERO_ROOT)

export async function stopHeroStack(): Promise<void> {
  await stopDaemonProcess(PATHS.daemonSocket, PATHS.daemonPidPath)
  await stopDaemonProcess(PATHS.ptySocket, PATHS.ptyPidPath, { force: true })
}

function classifierKeyEnv(parent: NodeJS.ProcessEnv): Record<string, string> {
  const name = "TYPESAFE_API_KEY"
  const exported = parent[name]?.trim()
  if (exported) return { [name]: exported }
  try {
    const stored = JSON.parse(readFileSync(join(homedir(), ".rove", "secrets.json"), "utf8")) as Record<string, unknown>
    const value = stored[name]
    return typeof value === "string" && value.trim() ? { [name]: value.trim() } : {}
  } catch {
    return {}
  }
}

export const CAPTURE_SHELL_DIR: string = join(HERO_ROOT, "shell")

export function ensureCaptureShell(): void {
  const bin = join(CAPTURE_SHELL_DIR, "bin")
  mkdirSync(bin, { recursive: true })
  const write = (path: string, body: string, mode?: number) => {
    let current: string | undefined
    try {
      current = readFileSync(path, "utf8")
    } catch {
      current = undefined
    }
    if (current !== body) writeFileSync(path, body, "utf8")
    if (mode !== undefined) chmodSync(path, mode)
  }
  write(
    join(CAPTURE_SHELL_DIR, ".zshrc"),
    [
      "# Written by packages/rove-harness/e2e/hero-env.ts — the capture shell is the",
      "# fixture's, not the operator's. See ensureCaptureShell() for why.",
      "PROMPT='%F{8}%1~%f $ '",
      "RPROMPT=''",
      `path=(${JSON.stringify(bin)} $path)`,
      "",
    ].join("\n"),
  )
  write(
    join(bin, "rove"),
    ["#!/bin/sh", "# Written by hero-env.ts: `rove` in a capture shell is this branch's build.", `exec bun ${JSON.stringify(HERO_CLI)} "$@"`, ""].join("\n"),
    0o755,
  )
}

const COLOR_SUPPRESSORS = ["NO_COLOR", "CI", "FORCE_COLOR"] as const

export function heroEnv(parent: NodeJS.ProcessEnv = process.env): Record<string, string> {
  assertHeroIsolation()
  const env = buildFixtureEnv({
    root: HERO_ROOT,
    home: HERO_HOME,
    ports: PORTS,
    homePolicy: "keep",
    parentEnv: parent,
    extra: { ...classifierKeyEnv(parent), ZDOTDIR: CAPTURE_SHELL_DIR, ROVE_FAKE_UPDATE: "0.0.0" },
  })
  for (const name of COLOR_SUPPRESSORS) delete env[name]
  return env
}

export function heroPtyCommand(): string {
  const inline = [
    `ROVE_HOME_DIR=${HERO_HOME}`,
    `ROVE_HOME_DIR=${HERO_HOME}`,
    `ROVE_SANDBOX_HOME_DIR=${HERO_HOME}`,
    `ROVE_SANDBOX_HOME_DIR=${HERO_HOME}`,
    `ROVE_DAEMON_SOCKET_PATH=${HERO_DAEMON_SOCKET}`,
    `ROVE_DAEMON_SOCKET_PATH=${HERO_DAEMON_SOCKET}`,
    `ROVE_PTY_SOCKET_PATH=${HERO_PTY_SOCKET}`,
    `ROVE_PTY_SOCKET_PATH=${HERO_PTY_SOCKET}`,
    "ROVE_TASK_ID=",
    "ROVE_TASK_ID=",
    "ROVE_TAB_ID=",
    "ROVE_TAB_ID=",
  ]
    .map((pair) => pair.replace(/=(.+)$/, (_, value: string) => `='${value}'`))
    .join(" ")
  return `unset ${[...CLAUDE_MARKERS, ...COLOR_SUPPRESSORS].join(" ")}; ${inline} bun run dev:sandbox`
}
