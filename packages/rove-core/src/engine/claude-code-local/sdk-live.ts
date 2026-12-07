import { appendFileSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "@sma1lboy/rove-daemon/compat-env"
import { resolveDaemonHomeDir } from "@sma1lboy/rove-daemon/daemon/paths"

export const CLAUDE_SDK_SUBCOMMAND = "_claude-sdk"
export const CLAUDE_SDK_ENGINE = "claude-sdk"
export const sdkEngineOver = (base: string): string => `${CLAUDE_SDK_ENGINE}-${base}`
export const isSdkEngine = (id: string | undefined): boolean =>
  id === CLAUDE_SDK_ENGINE || id?.startsWith(`${CLAUDE_SDK_ENGINE}-`) === true

export const SDK_MODES = ["default", "acceptEdits", "plan", "auto", "bypassPermissions"] as const
export type SdkMode = (typeof SDK_MODES)[number]

export interface SdkAsk {
  readonly id: string
  readonly title: string
  readonly body: readonly string[]
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
}

export interface SdkLive {
  readonly pid: number
  readonly working: boolean
  readonly mode: SdkMode | null
  readonly text: string
  readonly settled: string
  readonly tool: string | null
  readonly ask: SdkAsk | null
}

export type SdkControl =
  | { readonly op: "answer"; readonly id: string; readonly key: string }
  | { readonly op: "mode"; readonly mode: SdkMode }

const SAFE = /^[A-Za-z0-9_-]{1,64}$/

function base(taskId: string, tabId: string, homeDir?: string): string {
  if (!SAFE.test(taskId) || !SAFE.test(tabId)) throw new Error("bad task or tab id")
  return join(resolveDaemonHomeDir(homeDir), ROVE_STATE_DIR_BASENAME, "sdk-live", `${taskId}.${tabId}`)
}

export const sdkLivePath = (taskId: string, tabId: string, homeDir?: string): string =>
  `${base(taskId, tabId, homeDir)}.json`

export const sdkControlPath = (taskId: string, tabId: string, homeDir?: string): string =>
  `${base(taskId, tabId, homeDir)}.control`

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export function readSdkLive(path: string): SdkLive | null {
  try {
    const live = JSON.parse(readFileSync(path, "utf8")) as SdkLive
    return typeof live.pid === "number" && alive(live.pid) ? live : null
  } catch {
    return null
  }
}

export function sendSdkControl(path: string, control: SdkControl): void {
  mkdirSync(dirname(path), { recursive: true })
  appendFileSync(path, `${JSON.stringify(control)}\n`)
}
