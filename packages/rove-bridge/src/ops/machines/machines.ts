import type { MachineReason, MachineStatus } from "@sma1lboy/rove-client/machines/hub.ts"
import { machineDaemonSocket } from "@sma1lboy/rove-core/machines/forward.ts"
import { type MachineEntry, listMachines, sshTargetOf, updateMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import {
  SANDBOX_PROVIDERS,
  type SandboxProvider,
  createSandboxMachine,
  disposeSandboxMachine,
  e2bStatus,
  forgetSandboxKey,
  isSandboxProvider,
  isSandboxSize,
  pruneSandboxMachines,
  sandboxApiKey,
  sandboxKeptUntil,
  sandboxLabel,
  sandboxStatus,
  saveSandboxKey,
  setSandboxGithub,
  setSandboxSize,
} from "@sma1lboy/rove-core/machines/sandbox.ts"
import { startSandbox } from "@sma1lboy/rove-core/machines/sandboxes/wake.ts"
import { CURRENT_VERSION, isNewerSemver } from "@sma1lboy/rove-core/version.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { flag } from "../args.ts"
import type { Args, OpContext, OpTable } from "../types.ts"
import { attempt, machineOf } from "./machine-outcome.ts"
import { type ManageDeps, createManageOps, createOnce } from "./manage.ts"

interface MachineRepo {
  readonly id: string
  readonly primary: string | null
  readonly checkouts: readonly string[]
}

function repoRows(raw: unknown): MachineRepo[] {
  const rows = (raw as { repos?: unknown } | null)?.repos
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row: { id?: unknown; primary?: unknown; checkouts?: unknown }) =>
    typeof row?.id === "string" && Array.isArray(row.checkouts)
      ? [
          {
            id: row.id,
            primary: typeof row.primary === "string" ? row.primary : null,
            checkouts: row.checkouts.filter((c): c is string => typeof c === "string"),
          },
        ]
      : [],
  )
}

interface MachineEngine {
  readonly id: string
  readonly name?: string
  readonly installed?: boolean
}

function engineRows(raw: unknown): MachineEngine[] {
  const rows = (raw as { engines?: unknown } | null)?.engines
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row: { id?: unknown; name?: unknown; installed?: unknown }) =>
    typeof row?.id === "string"
      ? [
          {
            id: row.id,
            ...(typeof row.name === "string" ? { name: row.name } : {}),
            ...(typeof row.installed === "boolean" ? { installed: row.installed } : {}),
          },
        ]
      : [],
  )
}

export interface MachineRow {
  readonly alias: string
  readonly hostLabel: string
  readonly state: MachineStatus["state"]
  readonly version: string | null
  readonly reason: MachineReason | null
  readonly behind: boolean
}

export class MachineStore {
  private rows: readonly MachineRow[] = []

  constructor(private readonly hubVersion: string = CURRENT_VERSION) {}

  set(statuses: readonly MachineStatus[]): void {
    this.rows = statuses
      .filter((s) => !s.duplicateOf)
      .map((s) => ({
        alias: s.alias,
        hostLabel: s.hostLabel,
        state: s.state,
        version: s.version ?? null,
        reason: s.state === "online" ? null : (s.reason ?? null),
        behind: s.version ? isNewerSemver(this.hubVersion, s.version) : false,
      }))
  }

  get(): readonly MachineRow[] {
    return this.rows
  }
}

export const machineStore = new MachineStore()

const PRUNE_EVERY_MS = 30_000
const CHECK_OFFLINE_MS = 3_000
const PROBE_MS = 15_000
let prunedAt = 0
let probing = false
const silent = new Set<string>()
const keptUntil = new Map<string, string>()

function pruneSoon(offline: boolean): void {
  if (probing || Date.now() - prunedAt < (offline ? CHECK_OFFLINE_MS : PRUNE_EVERY_MS)) return
  prunedAt = Date.now()
  probing = true
  const answers = (entry: MachineEntry) =>
    Promise.race([
      machineDaemonSocket(entry).then(Boolean, () => false),
      new Promise<boolean>((done) => setTimeout(done, PROBE_MS, false)),
    ])
  void pruneSandboxMachines()
    .then((boxes) =>
      Promise.all(
        boxes.map(async (box) => {
          const up = await answers(box)
          if (up) silent.delete(box.alias)
          else silent.add(box.alias)
          const until = up ? null : await sandboxKeptUntil(box.alias)
          if (until) keptUntil.set(box.alias, until)
          else keptUntil.delete(box.alias)
        }),
      ),
    )
    .catch(() => {})
    .finally(() => {
      probing = false
    })
}

const addressOf = (m: MachineEntry): string => `${sshTargetOf(m)}${m.port ? `:${m.port}` : ""}`

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err))

function runMachinesList(store: MachineStore) {
  const registered = listMachines()
  const unexplained = (alias: string) =>
    !keptUntil.has(alias) && store.get().some((row) => row.alias === alias && row.state === "offline")
  pruneSoon(registered.some((m) => m.sandbox && unexplained(m.alias)))
  const boxes = new Map(registered.flatMap((m) => (m.sandbox ? [[m.alias, m.sandbox] as const] : [])))
  const relayed = new Set(registered.flatMap((m) => (m.relay ? [m.alias] : [])))
  const addresses = new Map(registered.flatMap((m) => (m.relay || m.sandbox ? [] : [[m.alias, addressOf(m)] as const])))
  const machines = store.get().map((row) => {
    const box = boxes.get(row.alias)
    if (relayed.has(row.alias)) return { ...row, relay: true }
    if (!box) {
      const address = addresses.get(row.alias)
      return address ? { ...row, address } : row
    }
    const unanswered =
      (row.state !== "online" && row.state !== "mismatch" && Boolean(row.reason)) ||
      (silent.has(row.alias) && row.state === "online")
    if (!unanswered) keptUntil.delete(row.alias)
    return {
      ...row,
      hostLabel: row.alias,
      sandbox: true,
      ...(isSandboxProvider(box.provider) ? { sandboxProvider: box.provider } : {}),
      ...(box.owner ? { sandboxOwner: box.owner } : {}),
      ...(unanswered ? { state: "offline" as const, reason: "sandbox-silent" } : {}),
      ...(unanswered && keptUntil.has(row.alias)
        ? { reason: "sandbox-stopped", keptUntil: keptUntil.get(row.alias) }
        : {}),
      ...(box.closeFailed ? { closeFailed: box.closeFailed } : {}),
    }
  })
  return { machines, sandboxes: SANDBOX_PROVIDERS.filter((provider) => sandboxApiKey(provider)) }
}

async function runMachinesRepos(store: MachineStore, args: Args, ctx: OpContext) {
  const machine = machineOf(args)
  if (!machine && args.machine !== "local")
    throw new BridgeError("BAD_ARGS", "machine must name a registered machine, or `local`")
  const state = store.get().find((row) => row.alias === machine)?.state
  if (state !== undefined && state !== "online") {
    const reason = state === "mismatch" || state === "unsupported" ? "outdated" : "offline"
    return { repos: [], reason, message: `machine "${machine}" is ${state}` }
  }
  const out = await attempt(ctx.api.verb<unknown>("repo-list", [], machine))
  return out.ok ? { repos: repoRows(out.result) } : { repos: [], reason: out.reason, message: out.message }
}

async function runSandboxNew(args: Args, ctx: OpContext) {
  if (!isSandboxProvider(args.provider)) throw new BridgeError("BAD_ARGS", "provider must be e2b or daytona")
  const provider: SandboxProvider = args.provider
  if (args.size !== undefined && !isSandboxSize(args.size)) {
    throw new BridgeError("BAD_ARGS", "size must be small, medium or large")
  }
  if (args.size !== undefined && provider !== "daytona") {
    throw new BridgeError("BAD_ARGS", "size only applies to a Daytona sandbox")
  }
  if (!sandboxApiKey(provider)) {
    const label = sandboxLabel(provider)
    const code = provider === "e2b" ? "E2B_UNAVAILABLE" : "DAYTONA_UNAVAILABLE"
    throw new BridgeError(code, `no ${label} key: add one in Connectors → ${label}`)
  }
  try {
    const entry = await createSandboxMachine({
      provider,
      ...(isSandboxSize(args.size) ? { size: args.size } : {}),
      ...(ctx.progress ? { onProgress: ctx.progress } : {}),
    })
    return { alias: entry.alias }
  } catch (err) {
    throw new BridgeError("SANDBOX_FAILED", message(err))
  }
}

async function runSandboxConnect(provider: SandboxProvider, args: Args) {
  if (typeof args.apiKey !== "string") throw new BridgeError("BAD_ARGS", "apiKey must be a string")
  try {
    await saveSandboxKey(provider, args.apiKey)
  } catch (err) {
    throw new BridgeError(provider === "e2b" ? "E2B_KEY_REJECTED" : "DAYTONA_KEY_REJECTED", message(err))
  }
  return sandboxStatus(provider)
}

async function runMachinesEngines(store: MachineStore, args: Args, ctx: OpContext) {
  const machine = machineOf(args)
  if (!machine) throw new BridgeError("BAD_ARGS", "machine must name a registered machine")
  if (store.get().find((row) => row.alias === machine)?.state !== "online") return { engines: [] }
  const out = await attempt(ctx.api.verb<unknown>("engine-list", ["--status"], machine))
  return { engines: out.ok ? engineRows(out.result) : [] }
}

async function runSandboxClose(args: Args) {
  const machine = machineOf(args)
  if (!machine || !listMachines().some((m) => m.alias === machine && m.sandbox))
    throw new BridgeError("BAD_ARGS", "machine must name a sandbox machine")
  await disposeSandboxMachine(machine)
  silent.delete(machine)
  return { ok: true }
}

async function runSandboxStart(args: Args) {
  const entry = listMachines().find((m) => m.alias === machineOf(args) && m.sandbox)
  if (!entry) throw new BridgeError("BAD_ARGS", "machine must name a sandbox machine")
  await startSandbox(entry, () => machineDaemonSocket(entry)).catch((err: unknown) => {
    throw new BridgeError("SANDBOX_FAILED", message(err))
  })
  updateMachine(entry.alias, { checkedAt: new Date().toISOString() })
  silent.delete(entry.alias)
  keptUntil.delete(entry.alias)
  return { ok: true }
}

export function createMachineOps(store: MachineStore = machineStore, manage: Omit<ManageDeps, "rows"> = {}): OpTable {
  const once = createOnce()
  return {
    ...createManageOps({ rows: store, ...manage }),
    "machines.list": {
      kind: "read",
      destructive: false,
      wraps:
        "MachineFeed.machinesSignal (the daemon's machines channel, as the TUI sidebar shows it), and the sandbox providers with a key here",
      async run() {
        return runMachinesList(store)
      },
    },
    "machines.repos": {
      kind: "read",
      destructive: false,
      wraps: "repo-list (on `machine`, or here for `local`): that machine's repos by id, with their checkouts",
      run: (args, ctx) => runMachinesRepos(store, args, ctx),
    },
    "machines.update": {
      kind: "write",
      destructive: false,
      wraps: "machine-update --to `machine` (that machine updates its Rove and restarts its daemon; minutes)",
      async run(args, ctx) {
        const machine = machineOf(args)
        if (!machine) throw new BridgeError("BAD_ARGS", "machine must name a registered machine")
        return once(machine, () => attempt(ctx.api.verb<unknown>("machine-update", [flag("to", machine)])))
      },
    },
    "machines.engines": {
      kind: "read",
      destructive: false,
      wraps: "engine-list --status (on `machine`): the engines that machine lists, and whether each one's CLI is there",
      run: (args, ctx) => runMachinesEngines(store, args, ctx),
    },
    "machines.sandboxNew": {
      kind: "write",
      destructive: false,
      wraps:
        "rove machine sandbox new e2b|daytona: opens a cloud sandbox, installs Rove there and registers it as a machine",
      run: (args, ctx) => runSandboxNew(args, ctx),
    },
    "machines.sandboxStart": {
      kind: "write",
      destructive: false,
      wraps: "rove machine exec `machine` true: starts a sandbox that stopped after an hour without use",
      run: (args) => once(`start:${String(args.machine)}`, () => runSandboxStart(args)),
    },
    "machines.sandboxClose": {
      kind: "write",
      destructive: true,
      wraps: "rove machine sandbox close `machine`: kills the sandbox and forgets its machine",
      run: (args) => runSandboxClose(args),
    },
    "daytona.status": {
      kind: "read",
      destructive: false,
      wraps:
        "where this machine's Daytona key comes from (env, saved, dotenv or none), whether new sandboxes get its GitHub login, and the default sandbox size",
      async run() {
        return sandboxStatus("daytona")
      },
    },
    "daytona.connect": {
      kind: "write",
      destructive: false,
      wraps:
        "rove machine sandbox login daytona: checks `apiKey` with Daytona, then saves it for this user only (0600)",
      run: (args) => runSandboxConnect("daytona", args),
    },
    "daytona.disconnect": {
      kind: "write",
      destructive: true,
      wraps:
        "forgets the Daytona key saved in Rove (refused while a Daytona sandbox is open); a key from DAYTONA_API_KEY or ~/.env stays",
      async run() {
        try {
          forgetSandboxKey("daytona")
        } catch (err) {
          throw new BridgeError("SANDBOXES_OPEN", message(err))
        }
        return sandboxStatus("daytona")
      },
    },
    "daytona.github": {
      kind: "write",
      destructive: false,
      wraps:
        "rove machine sandbox github allow|deny: whether new Daytona sandboxes get this machine's `gh auth token` as GH_TOKEN",
      async run(args) {
        if (typeof args.allow !== "boolean") throw new BridgeError("BAD_ARGS", "allow must be true or false")
        setSandboxGithub("daytona", args.allow)
        return sandboxStatus("daytona")
      },
    },
    "daytona.size": {
      kind: "write",
      destructive: false,
      wraps:
        "default size for new Daytona sandboxes: small (1 core, 1 GB), medium (2 cores, 4 GB) or large (4 cores, 8 GB)",
      async run(args) {
        if (!isSandboxSize(args.size)) throw new BridgeError("BAD_ARGS", "size must be small, medium or large")
        setSandboxSize(args.size)
        return sandboxStatus("daytona")
      },
    },
    "e2b.status": {
      kind: "read",
      destructive: false,
      wraps:
        "where this machine's E2B key comes from (env, saved, dotenv or none) and whether new sandboxes get its GitHub login",
      async run() {
        return e2bStatus()
      },
    },
    "e2b.connect": {
      kind: "write",
      destructive: false,
      wraps: "rove machine sandbox login e2b: checks `apiKey` with E2B, then saves it for this user only (0600)",
      run: (args) => runSandboxConnect("e2b", args),
    },
    "e2b.disconnect": {
      kind: "write",
      destructive: true,
      wraps:
        "forgets the E2B key saved in Rove (refused while a sandbox is open); a key from E2B_API_KEY or ~/.env stays",
      async run() {
        try {
          forgetSandboxKey("e2b")
        } catch (err) {
          throw new BridgeError("SANDBOXES_OPEN", message(err))
        }
        return e2bStatus()
      },
    },
    "e2b.github": {
      kind: "write",
      destructive: false,
      wraps:
        "rove machine sandbox github allow|deny: whether new sandboxes get this machine's `gh auth token` as GH_TOKEN",
      async run(args) {
        if (typeof args.allow !== "boolean") throw new BridgeError("BAD_ARGS", "allow must be true or false")
        setSandboxGithub("e2b", args.allow)
        return e2bStatus()
      },
    },
  }
}

export const machineOps: OpTable = createMachineOps()
