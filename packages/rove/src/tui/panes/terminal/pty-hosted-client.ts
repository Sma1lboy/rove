import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { ensurePtyHostReachable } from "@sma1lboy/rove-daemon/client/pty-process.ts"
import type { PtyDataEventPayload, PtyExitEventPayload } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { defaultShell } from "./pty-types"

export interface HostedRoute {
  readonly taskId: string
  feedFrame(dataB64: string, offset?: number): void
  remoteExited(pid: number | null | undefined): void
}

let shared: Promise<RoveDaemonClient> | null = null

const hostedByKey = new Map<string, Set<HostedRoute>>()

export function routeAdd(handle: HostedRoute): void {
  let set = hostedByKey.get(handle.taskId)
  if (!set) {
    set = new Set()
    hostedByKey.set(handle.taskId, set)
  }
  set.add(handle)
}

export function routeRemove(handle: HostedRoute): number {
  const set = hostedByKey.get(handle.taskId)
  if (!set) return 0
  set.delete(handle)
  if (set.size === 0) hostedByKey.delete(handle.taskId)
  return set.size
}

export function routeCount(key: string): number {
  return hostedByKey.get(key)?.size ?? 0
}

const dispatchInstalled = new WeakSet<RoveDaemonClient>()

function installDispatch(client: RoveDaemonClient): void {
  if (dispatchInstalled.has(client)) return
  dispatchInstalled.add(client)
  client.on("pty.data", (frame) => {
    const payload = frame.payload as PtyDataEventPayload
    const handles = hostedByKey.get(payload.key)
    if (handles) for (const handle of handles) handle.feedFrame(payload.data, payload.offset)
  })
  client.on("pty.exit", (frame) => {
    const payload = frame.payload as PtyExitEventPayload
    const handles = hostedByKey.get(payload.key)
    if (handles) for (const handle of [...handles]) handle.remoteExited(payload.pid)
  })
}

async function connectPtyClient(socketPath: string): Promise<RoveDaemonClient> {
  const client = new RoveDaemonClient(socketPath)
  await client.connect()
  installDispatch(client)
  return client
}

let rejoining: Promise<RoveDaemonClient> | null = null

export function rejoinSharedPtyClient(): Promise<RoveDaemonClient> {
  if (shared) return shared
  rejoining ??= connectPtyClient(defaultPtyHostSocketPath())
    .then((client) => {
      if (shared) {
        client.close()
        return shared
      }
      const p = Promise.resolve(client)
      shared = p
      client.onLifecycle("close", () => {
        if (shared === p) shared = null
      })
      return p
    })
    .finally(() => {
      rejoining = null
    })
  return rejoining
}

export function getSharedPtyClient(): Promise<RoveDaemonClient> {
  if (shared) return shared
  const p = (async () => {
    const socketPath = await ensurePtyHostReachable()
    const client = await connectPtyClient(socketPath)
    client.onLifecycle("close", () => {
      if (shared === p) shared = null
    })
    return client
  })()
  p.catch(() => {
    if (shared === p) shared = null
  })
  shared = p
  return p
}

const machineClients = new Map<string, Promise<RoveDaemonClient>>()

export function getMachinePtyClient(machine: string): Promise<RoveDaemonClient> {
  const cached = machineClients.get(machine)
  if (cached) return cached
  const p = (async () => {
    const { machinePtySocket } = await import("@sma1lboy/rove-core/machines/forward.ts")
    const client = new RoveDaemonClient(await machinePtySocket(machine))
    await client.connect()
    installDispatch(client)
    client.onLifecycle("close", () => {
      if (machineClients.get(machine) === p) machineClients.delete(machine)
    })
    return client
  })()
  p.catch(() => {
    if (machineClients.get(machine) === p) machineClients.delete(machine)
  })
  machineClients.set(machine, p)
  return p
}

export function peekSharedPtyClient(): Promise<RoveDaemonClient> | null {
  return shared
}

export function resetSharedPtyClientForTests(): void {
  shared = null
  rejoining = null
}

export function warmHostedShell(cwd: string, shell: string = defaultShell()): void {
  if ((process.env.ROVE_TERMINAL_BACKEND ?? "hosted") !== "hosted") return
  void getSharedPtyClient()
    .then((client) => client.request("pty.warm", { cwd, shell }))
    .catch(() => {})
}
