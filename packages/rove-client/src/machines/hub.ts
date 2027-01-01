import type { ReadableState } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { farClient } from "@sma1lboy/rove-core/machines/ask-machine.ts"
import { type DiscoverFailure, discoverMachine, isTooOld, learnedFrom } from "@sma1lboy/rove-core/machines/discover.ts"
import { markUnreachable } from "@sma1lboy/rove-core/machines/reachability.ts"
import {
  type MachineEntry,
  dedupeMachines,
  duplicateAliasOf,
  isRelayMachine,
  listMachines,
  readMachines,
  setMachineIdentity,
  updateMachine,
} from "@sma1lboy/rove-core/machines/registry.ts"
import type { SshFailureKind } from "@sma1lboy/rove-core/machines/ssh-failure.ts"
import { OFFLINE_RETRY_MAX_MS, type TunnelHandle, startTunnel } from "@sma1lboy/rove-core/machines/tunnel.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { logClient, logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import type { PanelShowPayload } from "@sma1lboy/rove-daemon/daemon/contracts/channels-events.ts"
import type { AttentionInboxItem } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { panelTarget } from "@sma1lboy/rove-daemon/daemon/contracts/panel-target.ts"
import type { ChannelName } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { RowStatusPayload } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"
import type { TaskStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import type { ActiveGate, TaskEngineState } from "../client/remote-orchestrator-payloads.ts"
import type { RowTokenMap } from "../client/remote-orchestrator-row-tokens.ts"
import type { WorktreeChangesMap } from "../client/remote-orchestrator-worktree-changes.ts"
import { RemoteOrchestrator } from "../client/remote-orchestrator.ts"

export const farPathKey = (alias: string, path: string): string => `${alias}:${path}`

export interface MachineStatus {
  readonly alias: string
  readonly hostLabel: string
  readonly hostname?: string
  readonly state: "connecting" | "online" | "offline" | "unsupported" | "mismatch"
  readonly version?: string
  readonly duplicateOf?: string
  readonly error?: string
  readonly reason?: MachineReason
}

export type MachineReason =
  | Exclude<SshFailureKind, "unknown">
  | "ssh-failed"
  | "no-rove"
  | "no-daemon"
  | "bad-status"
  | "too-old"
  | "handshake"
  | "no-forwarding"
  | "lost"

export function discoverReason(failure: DiscoverFailure): MachineReason {
  switch (failure.code) {
    case "SSH_FAILED":
      return !failure.ssh || failure.ssh === "unknown" ? "ssh-failed" : failure.ssh
    case "NO_ROVE":
      return "no-rove"
    case "NO_DAEMON":
      return "no-daemon"
    default:
      return isTooOld(failure) ? "too-old" : "bad-status"
  }
}

export interface RemoteLive {
  readonly activity: ReadonlyMap<string, TaskEngineState>
  readonly changes: WorktreeChangesMap
  readonly tokens: RowTokenMap
  readonly tabs: ReadonlyMap<string, number>
  readonly status: ReadonlyMap<string, TaskStatus>
  readonly asks: ReadonlyMap<string, RemoteAsks>
}

export interface RemoteAsks {
  readonly attention: readonly AttentionInboxItem[]
  readonly gates: readonly ActiveGate[]
}

export const NO_LIVE: RemoteLive = {
  activity: new Map(),
  changes: new Map(),
  tokens: new Map(),
  tabs: new Map(),
  status: new Map(),
  asks: new Map(),
}

interface MachineSlot {
  entry: MachineEntry
  tunnel?: TunnelHandle
  orchestrator?: RemoteOrchestrator
  unsubscribe?: () => void
  retry?: ReturnType<typeof setTimeout>
  tasks: readonly Task[]
  status: RowStatusPayload | null
  asks: RemoteAsks
  panelAt?: number
  heard?: true
}

const PEER_CHANNELS: readonly ChannelName[] = [
  "task.snapshot",
  "engine-state",
  "worktree.changes",
  "task.tokens",
  "row.status",
  "attention.inbox",
  "panel.show",
]

export class MachineHub {
  private readonly slots = new Map<string, MachineSlot>()
  private readonly machinesAcc = createStateCell<readonly MachineStatus[]>([], "machines.status")
  private readonly tasksAcc = createStateCell<Task[]>([], "machines.tasks")
  private readonly liveAcc = createStateCell<RemoteLive>(NO_LIVE, "machines.live")
  private readonly tabRevs = new Map<string, number>()
  private readonly panelListeners = new Set<(panel: PanelShowPayload) => void>()
  private disposed = false

  onPanel(listener: (panel: PanelShowPayload) => void): () => void {
    this.panelListeners.add(listener)
    return () => this.panelListeners.delete(listener)
  }

  machinesSignal(): ReadableState<readonly MachineStatus[]> {
    return this.machinesAcc
  }

  tasksSignal(): ReadableState<Task[]> {
    return this.tasksAcc
  }

  liveSignal(): ReadableState<RemoteLive> {
    return this.liveAcc
  }

  remoteTaskIds(): ReadonlySet<string> {
    const ids = new Set<string>()
    for (const slot of this.slots.values()) for (const task of slot.tasks) ids.add(String(task.id))
    return ids
  }

  sync(entries: readonly MachineEntry[] = dedupeMachines(listMachines())): void {
    if (this.disposed) return
    const wanted = new Map(entries.map((entry) => [entry.alias, entry]))
    const fresh: MachineEntry[] = []
    const kept = new Map<string, readonly Task[]>()
    for (const [alias, slot] of this.slots) {
      const next = wanted.get(alias)
      if (next && sameAddress(slot.entry, next) && slot.entry.checkedAt === next.checkedAt) {
        slot.entry = next
        continue
      }
      if (next && sameAddress(slot.entry, next)) kept.set(alias, slot.tasks)
      this.drop(alias)
    }
    for (const entry of entries) {
      if (this.slots.has(entry.alias)) continue
      const tasks = kept.get(entry.alias) ?? []
      this.slots.set(entry.alias, { entry, tasks, status: null, asks: { attention: [], gates: [] } })
      fresh.push(entry)
    }
    const known = new Map(this.machinesAcc.get().map((row) => [row.alias, row]))
    const renamed = entries.some((entry) => known.get(entry.alias)?.hostLabel !== (entry.label ?? entry.alias))
    if (fresh.length === 0 && !renamed && known.size === wanted.size) return
    this.machinesAcc.set(
      [...this.slots.values()].map(({ entry }) => ({
        alias: entry.alias,
        state: "connecting" as const,
        ...known.get(entry.alias),
        hostLabel: entry.label ?? entry.alias,
        ...(kept.has(entry.alias) ? { state: "connecting" as const, reason: undefined, error: undefined } : {}),
      })),
    )
    this.republishTasks()
    this.republishLive()
    for (const entry of fresh) void this.connect(entry)
  }

  private drop(alias: string): void {
    const slot = this.slots.get(alias)
    if (!slot) return
    this.slots.delete(alias)
    clearTimeout(slot.retry)
    slot.unsubscribe?.()
    slot.orchestrator?.dispose()
    slot.tunnel?.stop()
  }

  private retryLater(slot: MachineSlot, run: () => void): void {
    clearTimeout(slot.retry)
    slot.retry = setTimeout(run, OFFLINE_RETRY_MAX_MS)
    slot.retry.unref?.()
  }

  private async connect(entry: MachineEntry): Promise<void> {
    const slot = this.slots.get(entry.alias)
    if (!slot || this.disposed) return
    if (isRelayMachine(entry))
      return this.watchTunnel(
        entry,
        slot,
        startTunnel({ alias: entry.alias, config: entry, remoteDaemonSocket: "", remotePtySocket: "" }),
      )
    const found = await discoverMachine(entry.alias, entry)
    if (this.disposed || this.slots.get(entry.alias) !== slot) return
    const sockets = found.ok ? { daemon: found.status.socketPath, pty: found.status.ptySocketPath } : entry.sockets
    const failed = found.ok ? {} : { error: found.message, reason: discoverReason(found) }
    if (!sockets) {
      this.setStatus(entry.alias, { state: "offline", ...failed })
      markUnreachable(entry, OFFLINE_RETRY_MAX_MS * 2)
      this.retryLater(slot, () => void this.connect(slot.entry))
      return
    }
    if (!found.ok) this.setStatus(entry.alias, failed)
    const learned = found.ok ? learnedFrom(found) : {}
    if (found.ok) updateMachine(entry.alias, learned)
    const tunnel = startTunnel({
      alias: entry.alias,
      config: { ...entry, ...learned, sockets },
      remoteDaemonSocket: sockets.daemon,
      remotePtySocket: sockets.pty,
    })
    if (tunnel.state() === "unsupported") {
      slot.tunnel = tunnel
      this.setStatus(entry.alias, {
        state: "unsupported",
        error: "SSH unix-socket forwarding is not available on Windows",
        reason: "no-forwarding",
      })
      return
    }
    await this.watchTunnel(entry, slot, tunnel)
  }

  private async watchTunnel(entry: MachineEntry, slot: MachineSlot, tunnel: TunnelHandle): Promise<void> {
    slot.tunnel = tunnel
    tunnel.onState((state) => {
      if (this.slots.get(entry.alias) !== slot) return
      if (state === "online") void this.openOrchestrator(entry, tunnel)
      else if (state === "offline") {
        const known = this.machinesAcc.get().find((row) => row.alias === entry.alias)?.reason
        this.setStatus(entry.alias, { state: "offline", reason: known ?? "lost" })
        this.republishTasks()
      }
    })
    if (tunnel.state() === "online") await this.openOrchestrator(entry, tunnel)
  }

  private async openOrchestrator(entry: MachineEntry, tunnel: TunnelHandle): Promise<void> {
    const slot = this.slots.get(entry.alias)
    if (!slot || this.disposed) return
    if (slot.orchestrator) {
      if (!slot.unsubscribe || slot.orchestrator.connectionStateSignal().get() !== "online") return
      this.setStatus(entry.alias, { state: "online", error: undefined, reason: undefined })
      this.republishTasks()
      return
    }
    const client = farClient(tunnel.daemonSocketPath)
    const orchestrator = new RemoteOrchestrator(client, {
      role: "gui",
      channels: PEER_CHANNELS,
      expectForeignHome: true,
      onPeerIdentity: (peer) => this.onPeerIdentity(entry.alias, peer),
      ensureReachable: () => tunnelOnline(tunnel),
      reconnectMaxDelayMs: OFFLINE_RETRY_MAX_MS,
    })
    slot.orchestrator = orchestrator
    client.onChannel("panel.show", (panel) => this.takePanel(slot, panel))
    try {
      await orchestrator.init()
      if (this.slots.get(entry.alias) !== slot) return
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      const repeated = this.machinesAcc.get().find((row) => row.alias === entry.alias)?.error === message
      this.setStatus(entry.alias, { state: classifyHandshakeFailure(message), error: message, reason: "handshake" })
      if (!repeated) logClientError("machines", err)
      orchestrator.dispose()
      slot.orchestrator = undefined
      this.retryLater(slot, () => {
        if (tunnel.state() === "online") void this.openOrchestrator(entry, tunnel)
      })
      return
    }
    slot.heard = true
    const stopTasks = orchestrator.tasksSignal().subscribe(() => {
      slot.tasks = orchestrator.tasksSignal().get()
      this.republishTasks()
    })
    const stopConnection = orchestrator.connectionStateSignal().subscribe(() => {
      if (this.slots.get(entry.alias) !== slot) return
      if (orchestrator.connectionStateSignal().get() !== "online") {
        this.setStatus(entry.alias, { state: "offline", reason: "lost" })
        return this.republishTasks()
      }
      void this.readAsks(slot).then(() => {
        if (this.slots.get(entry.alias) !== slot || orchestrator.connectionStateSignal().get() !== "online") return
        this.setStatus(entry.alias, { state: "online", error: undefined, reason: undefined })
        this.republishTasks()
      })
    })
    const live = [
      orchestrator.engineStateSignal(),
      orchestrator.worktreeChangesSignal(),
      orchestrator.rowTokensSignal(),
    ].map((signal) => signal.subscribe(() => this.republishLive()))
    live.push(
      orchestrator.rowStatus.onChanged((payload) => this.takeStatus(slot, payload)),
      orchestrator.attentionInboxSignal().subscribe(() => void this.readGates(slot)),
      orchestrator.tabs.onChanged(({ taskId }) => {
        this.tabRevs.set(taskId, (this.tabRevs.get(taskId) ?? 0) + 1)
        this.republishLive()
      }),
    )
    slot.unsubscribe = () => {
      stopTasks()
      stopConnection()
      for (const stop of live) stop()
    }
    slot.tasks = orchestrator.tasksSignal().get()
    await this.readAsks(slot)
    if (this.slots.get(entry.alias) !== slot || orchestrator.connectionStateSignal().get() !== "online") return
    this.setStatus(entry.alias, {
      state: "online",
      version: orchestrator.daemonVersionSignal().get() ?? undefined,
      error: undefined,
      reason: undefined,
    })
    this.republishTasks()
    this.republishLive()
    logClient("machines", `${entry.alias} online (${slot.tasks.length} tasks)`)
  }

  private takePanel(slot: MachineSlot, raw: unknown): void {
    const panel = panelTarget(raw)
    if (!panel || panel.at === slot.panelAt) return
    slot.panelAt = panel.at
    if (!slot.heard || !slot.tasks.some((task) => String(task.id) === panel.taskId)) return
    for (const listener of this.panelListeners) listener({ ...panel, at: Date.now() })
  }

  private takeStatus(slot: MachineSlot, payload: RowStatusPayload): void {
    slot.status = payload
    this.republishLive()
  }

  private async readAsks(slot: MachineSlot): Promise<void> {
    const status = slot.orchestrator?.rowStatus.list().catch(() => null)
    await Promise.all([
      status?.then((payload) => payload?.tasks && this.takeStatus(slot, payload)),
      this.readGates(slot),
    ])
  }

  private async readGates(slot: MachineSlot): Promise<void> {
    const orchestrator = slot.orchestrator
    if (!orchestrator) return
    const attention = orchestrator.attentionInboxSignal().get()
    let gates: readonly ActiveGate[] = []
    if (attention.some((item) => item.state === "decision_needed")) {
      const read = await orchestrator.rpc.request<{ gates?: ActiveGate[] }>("gate.list").catch(() => null)
      if (orchestrator.attentionInboxSignal().get() !== attention) return
      gates = read?.gates ?? slot.asks.gates
    }
    slot.asks = { attention, gates }
    this.republishLive()
  }

  private republishLive(): void {
    const status = new Map<string, TaskStatus>()
    const asks = new Map<string, RemoteAsks>()
    const activity = new Map<string, TaskEngineState>()
    const changes = new Map<string, WorktreeChangesMap extends ReadonlyMap<string, infer V> ? V : never>()
    const tokens = new Map<string, RowTokenMap extends ReadonlyMap<string, infer V> ? V : never>()
    for (const slot of this.slots.values()) {
      const o = slot.orchestrator
      if (!o) continue
      for (const [id, state] of o.engineStateSignal().get()) activity.set(id, state)
      for (const [path, change] of o.worktreeChangesSignal().get() ?? [])
        changes.set(farPathKey(slot.entry.alias, path), change)
      for (const [id, chips] of o.rowTokensSignal().get()) tokens.set(id, chips)
      for (const [id, row] of Object.entries(slot.status?.tasks ?? {})) status.set(id, row)
      if (this.machinesAcc.get().find((row) => row.alias === slot.entry.alias)?.duplicateOf) continue
      asks.set(slot.entry.alias, slot.asks)
    }
    this.liveAcc.set({ activity, changes, tokens, tabs: new Map(this.tabRevs), status, asks })
  }

  private onPeerIdentity(
    alias: string,
    peer: { hostname: string; homeDir: string; daemonPid: number; roveVersion: string },
  ): void {
    if (!peer.hostname && !peer.homeDir) return
    const identity = { hostname: peer.hostname, homeDir: peer.homeDir, daemonPid: peer.daemonPid }
    setMachineIdentity(alias, identity)
    const shown = new Set(this.machinesAcc.get().flatMap((row) => (row.duplicateOf ? [] : [row.alias])))
    const machines = Object.entries(readMachines(loadStateFile())).filter(([name]) => shown.has(name))
    const duplicate = duplicateAliasOf(Object.fromEntries(machines), alias, identity)
    this.setStatus(alias, {
      hostname: peer.hostname || undefined,
      version: peer.roveVersion || undefined,
      duplicateOf: duplicate ?? undefined,
    })
  }

  private setStatus(alias: string, patch: Partial<MachineStatus>): void {
    const current = this.machinesAcc.get()
    const next = current.map((row) => (row.alias === alias ? { ...row, ...patch } : row))
    this.machinesAcc.set(next)
  }

  private republishTasks(): void {
    const merged: Task[] = []
    for (const slot of this.slots.values()) {
      const status = this.machinesAcc.get().find((row) => row.alias === slot.entry.alias)
      if (status?.duplicateOf) continue
      const hostLabel = status?.hostLabel || slot.entry.alias
      const stale = status?.state !== "online"
      for (const task of slot.tasks) merged.push(stampOrigin(task, slot.entry.alias, hostLabel, stale))
    }
    this.tasksAcc.set(merged)
  }

  dispose(): void {
    this.disposed = true
    for (const alias of [...this.slots.keys()]) this.drop(alias)
  }
}

function tunnelOnline(tunnel: TunnelHandle): Promise<void> {
  if (tunnel.state() === "online") return Promise.resolve()
  return new Promise((resolve) => {
    const off = tunnel.onState((state) => {
      if (state !== "online") return
      off()
      resolve()
    })
  })
}

export function classifyHandshakeFailure(message: string): MachineStatus["state"] {
  return /protocol v\d/i.test(message) ? "mismatch" : "offline"
}

function sameAddress(a: MachineEntry, b: MachineEntry): boolean {
  return (
    a.relay?.id === b.relay?.id &&
    a.host === b.host &&
    a.user === b.user &&
    a.port === b.port &&
    JSON.stringify(a.auth) === JSON.stringify(b.auth)
  )
}

export function stampOrigin(task: Task, machineId: string, hostLabel: string, stale = false): Task {
  return { ...task, origin: { machineId, hostLabel, ...(stale ? { stale: true } : {}) } }
}
