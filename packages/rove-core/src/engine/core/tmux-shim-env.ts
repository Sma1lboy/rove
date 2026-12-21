import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { quoteShellArg } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"

export const TMUX_SHIM_KEY = "terminal.tmuxShim"
export const TMUX_SHIM_ENV = "ROVE_TMUX_SHIM"
export const TMUX_SHIM_VERSION = "tmux 3.4"

const SCRIPT = '#!/bin/sh\nexec "${ROVE_BIN_PATH:-rove}" _tmux-shim "$@"\n'

export function tmuxShimDir(): string {
  return join(roveStateDir(), "tmux-shim")
}

export function tmuxShimEnabled(
  env: NodeJS.ProcessEnv = process.env,
  state: () => Record<string, unknown> = loadStateFile,
): boolean {
  const flag = env[TMUX_SHIM_ENV]
  if (flag === "1" || flag === "true") return true
  if (flag === "0" || flag === "false") return false
  return state()[TMUX_SHIM_KEY] === true
}

export function ensureTmuxShimScript(dir = tmuxShimDir()): string {
  const path = join(dir, "tmux")
  try {
    if (readFileSync(path, "utf8") === SCRIPT) return dir
  } catch {}
  mkdirSync(dir, { recursive: true })
  writeFileSync(path, SCRIPT)
  chmodSync(path, 0o755)
  return dir
}

export function tmuxPaneId(tabId: string, leafId: string): string | null {
  const tab = /^tab-(\d+)$/.exec(tabId)?.[1]
  const leaf = /^leaf-(\d+)$/.exec(leafId)?.[1]
  if (!tab || !leaf || Number(leaf) >= 1000) return null
  return `%${Number(tab) * 1000 + Number(leaf)}`
}

export function parseTmuxPaneId(paneId: string): { tabId: string; leafId: string } | null {
  const n = /^%(\d+)$/.exec(paneId)?.[1]
  if (!n || Number(n) < 1001) return null
  const num = Number(n)
  if (num % 1000 === 0) return null
  return { tabId: `tab-${Math.floor(num / 1000)}`, leafId: `leaf-${num % 1000}` }
}

export function tmuxWindowId(tabId: string): string {
  return `@${/^tab-(\d+)$/.exec(tabId)?.[1] ?? "0"}`
}

export function tmuxSocketValue(dir: string, taskId: string): string {
  return `${join(dir, taskId)},0,0`
}

export function isShimTmuxValue(value: string | undefined, dir = tmuxShimDir()): boolean {
  return value?.startsWith(`${dir}/`) === true
}

export function tmuxShimExports(taskId: string, tabId: string, leafId = "leaf-1", dir?: string): string {
  const pane = tmuxPaneId(tabId, leafId)
  if (!pane) return ""
  const shimDir = dir ?? ensureTmuxShimScript()
  return ` PATH=${quoteShellArg(shimDir)}:"$PATH" TMUX=${quoteShellArg(tmuxSocketValue(shimDir, taskId))} TMUX_PANE=${pane}`
}
