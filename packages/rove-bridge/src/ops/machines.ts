import type { MachineReason, MachineStatus } from "@sma1lboy/rove-client/machines/hub.ts"
import { listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { e2bApiKey } from "@sma1lboy/rove-core/machines/sandbox.ts"
import { CURRENT_VERSION, isNewerSemver } from "@sma1lboy/rove-core/version.ts"
import { BridgeError } from "../protocol.ts"
import { flag } from "./args.ts"
import { attempt, machineOf } from "./machine-outcome.ts"
import type { OpTable } from "./types.ts"

export interface MachineRepo {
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

export interface MachineEngine {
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

export function createMachineOps(store: MachineStore = machineStore): OpTable {
  return {
    "machines.list": {
      kind: "read",
      destructive: false,
      wraps:
        "MachineFeed.machinesSignal (the daemon's machines channel, as the TUI sidebar shows it), and the sandbox providers with a key here",
      async run() {
        const boxes = new Set(listMachines().flatMap((m) => (m.sandbox ? [m.alias] : [])))
        const machines = store.get().map((row) => (boxes.has(row.alias) ? { ...row, sandbox: true } : row))
        return { machines, sandboxes: e2bApiKey() ? ["e2b"] : [] }
      },
    },
    "machines.repos": {
      kind: "read",
      destructive: false,
      wraps: "repo-list (on `machine`, or here for `local`): that machine's repos by id, with their checkouts",
      async run(args, ctx) {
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
      },
    },
    "machines.update": {
      kind: "write",
      destructive: false,
      wraps: "machine-update --to `machine` (that machine updates its Rove and restarts its daemon; minutes)",
      async run(args, ctx) {
        const machine = machineOf(args)
        if (!machine) throw new BridgeError("BAD_ARGS", "machine must name a registered machine")
        return attempt(ctx.api.verb<unknown>("machine-update", [flag("to", machine)]))
      },
    },
    "machines.engines": {
      kind: "read",
      destructive: false,
      wraps: "engine-list --status (on `machine`): the engines that machine lists, and whether each one's CLI is there",
      async run(args, ctx) {
        const machine = machineOf(args)
        if (!machine) throw new BridgeError("BAD_ARGS", "machine must name a registered machine")
        if (store.get().find((row) => row.alias === machine)?.state !== "online") return { engines: [] }
        const out = await attempt(ctx.api.verb<unknown>("engine-list", ["--status"], machine))
        return { engines: out.ok ? engineRows(out.result) : [] }
      },
    },
  }
}

export const machineOps: OpTable = createMachineOps()
