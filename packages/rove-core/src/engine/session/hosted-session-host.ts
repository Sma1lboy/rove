import { basename } from "node:path"
import { BUILTIN_VENDORS } from "@sma1lboy/rove-core/types/vendor.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { PtyWriteResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { type TeardownScope, isUnderKey } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { engineSpec } from "../core/engine-spec.ts"
import { isGroupTab } from "./group-tab.ts"

export interface HostedSessionRpc {
  request<T = unknown>(name: string, payload?: unknown): Promise<T>
}

export async function writeHosted(rpc: HostedSessionRpc, key: string, data: string): Promise<boolean | undefined> {
  return (await rpc.request<PtyWriteResult | undefined>("pty.write", { key, data }))?.written
}

export interface HostedSessionClient {
  readonly rpc: HostedSessionRpc
  close(): void
}

export async function connectHostedSessionClient(socketPath: string): Promise<HostedSessionClient> {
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
  const [task, tab] = key.split("::")
  return (task ?? key) === taskId && !isGroupTab(tab)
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

export function commandHasEngineWord(command: readonly string[], engineBin: string): boolean {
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
