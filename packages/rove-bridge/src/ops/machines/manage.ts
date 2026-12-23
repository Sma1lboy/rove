import { sshConfigHosts } from "@sma1lboy/rove-core/machines/add/ssh-hosts.ts"
import {
  type MachineEntry,
  isRelayMachine,
  listMachines,
  removeMachine,
  updateMachine,
} from "@sma1lboy/rove-core/machines/registry.ts"
import { forgetRelayMachine } from "@sma1lboy/rove-core/machines/relay/forget.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { optOneOf, optText, text } from "../args.ts"
import type { Args, OpTable } from "../types.ts"
import { type ConnectRequest, type ConnectStep, MACHINE_FIXES, addressConfig, connectMachine } from "./connect.ts"
import { machineOf } from "./machine-outcome.ts"

const LABEL_MAX = 40
const FINGERPRINTS_MAX = 16
const ONLINE_WAIT_MS = 20_000
const POLL_MS = 200

interface Rows {
  get(): readonly { readonly alias: string; readonly state: string }[]
}

export interface ManageDeps {
  readonly rows: Rows
  readonly connect?: (request: ConnectRequest) => Promise<ConnectStep>
  readonly hosts?: typeof sshConfigHosts
  readonly waitMs?: number
}

export function createOnce(): <T>(key: string, run: () => Promise<T>) => Promise<T> {
  const running = new Map<string, Promise<unknown>>()
  return <T>(key: string, run: () => Promise<T>) => {
    const going = running.get(key) as Promise<T> | undefined
    if (going) return going
    const started = run().finally(() => running.delete(key))
    running.set(key, started)
    return started
  }
}

function registered(args: Args): MachineEntry {
  const alias = machineOf(args)
  const entry = listMachines().find((one) => one.alias === alias)
  if (!entry) throw new BridgeError("BAD_ARGS", "machine must name a registered machine")
  return entry
}

function label(args: Args): string | undefined {
  const name = optText(args, "name", LABEL_MAX)?.trim()
  if (name && /\p{Cc}/u.test(name)) throw new BridgeError("BAD_ARGS", "name must be one line of text")
  return name || undefined
}

function fingerprints(args: Args): readonly string[] | undefined {
  if (args.trust === undefined) return undefined
  if (
    !Array.isArray(args.trust) ||
    args.trust.length > FINGERPRINTS_MAX ||
    !args.trust.every((one) => typeof one === "string" && one.length <= 300)
  )
    throw new BridgeError("BAD_ARGS", "trust must be the fingerprints the person was shown")
  return args.trust
}

function connectTarget(args: Args): ConnectRequest["target"] | null {
  if (args.machine !== undefined) {
    const known = registered(args)
    if (isRelayMachine(known) || known.sandbox) throw new BridgeError("BAD_ARGS", "machine must be reached over ssh")
    const { alias: _, ...config } = known
    return { config, known }
  }
  const config = addressConfig(text(args, "target", 300))
  if (!config) return null
  const known = listMachines().find(
    (one) =>
      !one.relay &&
      !one.sandbox &&
      one.host === config.host &&
      one.user === config.user &&
      (one.port ?? 22) === (config.port ?? 22),
  )
  return { config: known ? { ...known } : config, ...(known ? { known } : {}) }
}

async function online(rows: Rows, alias: string, waitMs: number): Promise<void> {
  const until = Date.now() + waitMs
  while (Date.now() < until && rows.get().find((row) => row.alias === alias)?.state !== "online")
    await new Promise((done) => setTimeout(done, POLL_MS))
}

export function createManageOps(deps: ManageDeps): OpTable {
  const once = createOnce()
  const connect = deps.connect ?? connectMachine
  return {
    "machines.hosts": {
      kind: "read",
      destructive: false,
      wraps: "the Host entries of this computer's ~/.ssh/config that are not registered yet (git hosts left out)",
      async run() {
        const taken = new Set(listMachines().map((one) => one.host))
        return { hosts: (deps.hosts ?? sshConfigHosts)().filter(({ host }) => !taken.has(host)) }
      },
    },
    "machines.add": {
      kind: "write",
      destructive: false,
      wraps:
        "rove machine add `target`, or rove machine doctor `machine`, one question at a time: an unknown host key comes back as fingerprints and is trusted only when the same ones return in `trust`; `fix` installs or updates Rove there",
      async run(args, { api }) {
        const target = connectTarget(args)
        if (!target) return { step: "failed", target: String(args.target), reason: "bad-address" } satisfies ConnectStep
        const trust = fingerprints(args)
        const fix = optOneOf(args, "fix", MACHINE_FIXES)
        const { host, user, port } = target.config
        return once(JSON.stringify(["add", host, user, port, fix, trust]), async () => {
          const step = await connect({
            target,
            ...(trust ? { trust } : {}),
            ...(fix ? { fix } : {}),
            ownDaemonPid: () =>
              api.rpc<{ daemonPid?: number }>("daemon.status", {}).then(
                (own) => own.daemonPid,
                () => undefined,
              ),
          })
          if (step.step === "added") await online(deps.rows, step.alias, deps.waitMs ?? ONLINE_WAIT_MS)
          return step
        })
      },
    },
    "machines.rename": {
      kind: "write",
      destructive: false,
      wraps: "sets the name this computer shows for `machine` (its alias, which the CLI and sessions use, stays)",
      async run(args) {
        const entry = registered(args)
        updateMachine(entry.alias, { label: label(args) })
        return { ok: true }
      },
    },
    "machines.remove": {
      kind: "write",
      destructive: true,
      wraps: "rove machine remove `machine`: forgets it here; nothing on that machine changes",
      async run(args) {
        const alias = machineOf(args)
        if (!alias) throw new BridgeError("BAD_ARGS", "machine must name a registered machine")
        const entry = listMachines().find((one) => one.alias === alias)
        if (!entry) return { ok: true }
        if (entry.sandbox) throw new BridgeError("BAD_ARGS", "close a sandbox with machines.sandboxClose")
        return once(`remove ${entry.alias}`, async () => {
          if (!isRelayMachine(entry)) {
            removeMachine(entry.alias)
            return { ok: true }
          }
          const { toldHost, keyKept } = await forgetRelayMachine(entry)
          if (keyKept !== undefined) throw new BridgeError("RELAY_KEY_KEPT", keyKept)
          return { ok: true, toldHost }
        })
      },
    },
  }
}
