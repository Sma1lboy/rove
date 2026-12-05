import { basename } from "node:path"
import { BUILTIN_VENDORS, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import { ensurePtyHostReachable } from "@sma1lboy/rove-daemon/client/pty-process"
import { defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/paths"
import type { PtyOpenResult, PtyPeekResult } from "@sma1lboy/rove-daemon/daemon/protocol"
import {
  type PtyScope,
  type TeardownScope,
  aliasKey,
  isUnderKey,
  unclaimedSessions,
} from "@sma1lboy/rove-daemon/daemon/pty-alias"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty-host"
import type { TerminalDefaultColors } from "@sma1lboy/rove-daemon/daemon/terminal-colors"
import { readPersistedTerminalDefaultColors } from "../theme/terminal-colors.ts"
import { withDeliveryLock } from "./delivery-lock.ts"
import { engineSpec } from "./engine-spec.ts"
import { PASTE_READY_POLL_MS, PASTE_READY_TIMEOUT_MS, bracketedPasteActive, encodePaste } from "./paste-readiness.ts"
import type { EngineSessionLaunch } from "./session-launch.ts"

export interface HostedSessionRpc {
  request<T = unknown>(name: string, payload?: unknown): Promise<T>
}

export interface HostedSessionClient {
  readonly rpc: HostedSessionRpc
  close(): void
}

async function connectHostedSessionClient(socketPath: string): Promise<HostedSessionClient> {
  const client = new RoveDaemonClient(socketPath)
  try {
    await client.connect()
  } catch (error) {
    client.close()
    throw error
  }
  return { rpc: client, close: () => client.close() }
}

export async function openHostedSessionHost(): Promise<HostedSessionClient | null> {
  try {
    return await connectHostedSessionClient(defaultPtyHostSocketPath())
  } catch {
    return null
  }
}

export async function ensureHostedSessionHost(): Promise<HostedSessionClient> {
  return connectHostedSessionClient(await ensurePtyHostReachable())
}

export async function listHostedSessionsOrNull(rpc: HostedSessionRpc): Promise<PtySessionInfo[] | null> {
  try {
    const { sessions } = await rpc.request<{ sessions: PtySessionInfo[] }>("pty.list", {})
    return sessions ?? []
  } catch {
    return null
  }
}

export async function listHostedSessions(rpc: HostedSessionRpc): Promise<PtySessionInfo[]> {
  return (await listHostedSessionsOrNull(rpc)) ?? []
}

export function isHostedTaskKey(key: string, taskId: string): boolean {
  return (key.split("::")[0] ?? key) === taskId
}

export function hostedTaskKeys(sessions: readonly PtySessionInfo[], taskId: string, scope?: TeardownScope): string[] {
  return sessions
    .filter(
      (session) =>
        (isHostedTaskKey(session.key, taskId) && !scope?.spare.some((base) => isUnderKey(session.key, base))) ||
        (scope?.also.some((base) => isUnderKey(session.key, base)) ?? false),
    )
    .map((session) => session.key)
}

export interface KillHostedSessionsOpts {
  readonly wait?: boolean
}

export async function killHostedSessions(
  rpc: HostedSessionRpc,
  keys: readonly string[],
  opts?: KillHostedSessionsOpts,
): Promise<void> {
  const payload = opts?.wait === true ? { wait: true } : {}
  await Promise.all(keys.map((key) => rpc.request("pty.kill", { key, ...payload }).catch(() => {})))
}

function commandHasEngineWord(command: readonly string[], engineBin: string): boolean {
  for (const part of command) {
    for (const token of part.split(/\s+/)) {
      const bare = token.replace(/^['"]+|['"]+$/g, "")
      if (bare && basename(bare) === engineBin) return true
    }
  }
  return false
}

function builtinEngineBins(): string[] {
  return BUILTIN_VENDORS.flatMap((vendor) => {
    const entry = engineSpec(vendor)
    return [entry.defaultCommand[0], ...(entry.processNames ?? [])]
  }).filter((bin): bin is string => Boolean(bin))
}

export function sessionArgvNamesEngine(command: readonly string[] | undefined, engineBin?: string): boolean {
  if (!command || command.length === 0) return false
  if (engineBin && commandHasEngineWord(command, engineBin)) return true
  return builtinEngineBins().some((bin) => commandHasEngineWord(command, bin))
}

function tabOrder(key: string): number {
  const n = Number(/tab-(\d+)$/.exec(key)?.[1])
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY
}

export function findHostedEngineKey(
  sessions: readonly PtySessionInfo[],
  taskId: string,
  engineBin?: string,
  scope?: PtyScope,
): string | null {
  if (scope?.alias) {
    const key = aliasKey(scope.alias)
    if (sessions.some((s) => s.alive && s.key === key)) return key
  }
  const mine = unclaimedSessions(sessions, scope)
    .filter((s) => s.alive && isHostedTaskKey(s.key, taskId))
    .sort((a, b) => tabOrder(a.key) - tabOrder(b.key))
  const tab1 = mine.find((s) => s.key === `${taskId}::tab-1`)
  if (tab1) return tab1.key
  if (engineBin) {
    const byCommand = mine.find((s) => commandHasEngineWord(s.command, engineBin))
    if (byCommand) return byCommand.key
  }
  return mine.find((s) => sessionArgvNamesEngine(s.command))?.key ?? null
}

const SUBMIT_DELAY_MS = 150

export interface HostedPromptDeliveryOpts {
  readonly vendor?: VendorId | null
  readonly pasteReadyTimeoutMs?: number
}

export interface PromptWriteOutcome {
  readonly bytes: number
  readonly ready: boolean
  readonly confirmed: boolean
}

const CONFIRM_TAIL_CHARS = 24

const CONFIRM_TIMEOUT_MS = 2_000
const CONFIRM_POLL_MS = 100

function flatten(text: string): string {
  return text.replace(/\s+/g, " ")
}

async function confirmPromptLanded(
  rpc: HostedSessionRpc,
  key: string,
  prompt: string,
  sinceOffset: number,
): Promise<boolean> {
  const tail = flatten(prompt).trim().slice(-CONFIRM_TAIL_CHARS)
  if (tail.length === 0) return false
  const deadline = Date.now() + CONFIRM_TIMEOUT_MS
  for (;;) {
    const peek = await rpc.request<PtyPeekResult>("pty.peek", { key, sinceOffset })
    if (!peek.alive) return false
    if (flatten(Buffer.from(peek.data, "base64").toString("utf8")).includes(tail)) return true
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_POLL_MS))
  }
}

async function writeAndConfirm(
  rpc: HostedSessionRpc,
  key: string,
  prompt: string,
  sinceOffset: number,
  opts?: HostedPromptDeliveryOpts,
): Promise<PromptWriteOutcome> {
  const ready = await awaitPasteReady(rpc, key, { timeoutMs: opts?.pasteReadyTimeoutMs })
  const { bytes } = await writeHostedPrompt(rpc, key, prompt, { ready, vendor: opts?.vendor })
  const confirmed = await confirmPromptLanded(rpc, key, prompt, sinceOffset)
  return { bytes, ready, confirmed }
}

export async function writeHostedPromptIfLive(
  rpc: HostedSessionRpc,
  key: string,
  prompt: string,
  opts?: HostedPromptDeliveryOpts,
): Promise<PromptWriteOutcome | null> {
  const peek = await rpc.request<PtyPeekResult>("pty.peek", { key })
  if (!peek.alive) return null
  return writeAndConfirm(rpc, key, prompt, peek.offset, opts)
}

export async function awaitPasteReady(
  rpc: HostedSessionRpc,
  key: string,
  opts: { readonly timeoutMs?: number; readonly sleep?: (ms: number) => Promise<void> } = {},
): Promise<boolean> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const deadline = Date.now() + (opts.timeoutMs ?? PASTE_READY_TIMEOUT_MS)
  for (;;) {
    const peek = await rpc.request<PtyPeekResult>("pty.peek", { key })
    if (!peek.alive) return false
    if (bracketedPasteActive(Buffer.from(peek.data, "base64").toString("latin1"))) return true
    if (Date.now() >= deadline) return false
    await sleep(PASTE_READY_POLL_MS)
  }
}

export async function writeHostedPrompt(
  rpc: HostedSessionRpc,
  key: string,
  prompt: string,
  opts?: { readonly ready?: boolean; readonly vendor?: VendorId | null },
): Promise<{ readonly bytes: number }> {
  const bracketed = opts?.ready ?? (await awaitPasteReady(rpc, key))
  const capabilities = opts?.vendor ? engineSpec(opts.vendor).capabilities : undefined
  const prepared = capabilities?.preparePromptSubmission?.(prompt)
  const data = encodePaste(prepared ?? prompt, bracketed)
  await withDeliveryLock(key, async () => {
    await rpc.request("pty.write", { key, data })
    await new Promise((resolve) => setTimeout(resolve, SUBMIT_DELAY_MS))
    await rpc.request("pty.write", { key, data: `${capabilities?.beforePromptSubmit ?? ""}\r` })
  })
  return { bytes: Buffer.byteLength(data, "utf8") }
}

export const deliverToHostedKey = writeHostedPromptIfLive

export async function ensureHostedEngine(
  rpc: HostedSessionRpc,
  cwd: string,
  launch: EngineSessionLaunch,
  defaultColors: TerminalDefaultColors = readPersistedTerminalDefaultColors(),
): Promise<PtyOpenResult> {
  const result = await rpc.request<PtyOpenResult>("pty.open", {
    key: launch.key,
    cwd,
    command: launch.command,
    defaultColors,
    ...(launch.envPolicy ? { envPolicy: launch.envPolicy } : {}),
  })
  await rpc.request("pty.detach", { key: launch.key }).catch(() => {})
  return result
}

export {
  awaitEngineProcess,
  hostedSessionFailureLine,
  type PasteFirstMessageOptions,
  pastePromptWhenEngineUp,
} from "./hosted-session-readiness.ts"
