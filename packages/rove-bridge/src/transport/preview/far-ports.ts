import {
  type LoopbackAddress,
  type PortFailure,
  type PortForward,
  forwardPort,
} from "@sma1lboy/rove-core/machines/ports/port-forward.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import type { Listener } from "../../ops/session/panel.ts"
import { BridgeError } from "../protocol.ts"
import { hostAt, machineTag, originAt, placeOn, spotAt, tlsOf } from "./place.ts"

const AT_ONCE = process.platform === "win32" ? 6 : 32
const LOOK_MS = 10_000
const LOOK_AGAIN_MS = 2_000
const WATCH_MS = 25_000

export type PortState = "open" | PortFailure

export class PortDown extends Error {
  constructor(
    readonly state: PortFailure,
    host: string,
    machine: string,
  ) {
    super(`${host} on ${machine} is ${state}`)
  }
}

export interface FarPortsDeps {
  readonly homeOf: (taskId: string) => MachineEntry | null
  readonly machines: () => readonly MachineEntry[]
  readonly online: (alias: string) => boolean
  readonly onMachines: (listener: () => void) => void
  readonly forward?: typeof forwardPort
  readonly lookAgainMs?: number
  readonly lookMs?: number
  readonly watchMs?: number
}

export interface PortView {
  readonly state: PortState
  readonly missed: number
  readonly seen: string
}

type PageProbe =
  | { readonly reachable: false }
  | {
      readonly reachable: true
      readonly probe: (listener: Listener) => Promise<boolean | undefined>
      readonly seen: Map<string, boolean>
    }

interface Far {
  state: PortState | null
  address: LoopbackAddress
  sure: boolean
  missed: number
  asking: number
  looking: Promise<void> | null
  readonly queue: Array<() => void>
  readonly watching: Set<() => void>
  readonly forwards: Map<string, PortForward>
}

const other = (address: LoopbackAddress): LoopbackAddress => (address === "::1" ? "127.0.0.1" : "::1")
const addressesOf = (place: number, far: Far): string[] => {
  const { host } = spotAt(place)
  return host === "localhost" ? [far.address, other(far.address)] : [host]
}
const viewOf = ({ state, missed }: Far): PortView => ({
  state: state ?? "open",
  missed,
  seen: `${state ?? "open"} ${missed}`,
})

export class FarPorts {
  private readonly answered = new Map<string, Map<string, boolean>>()
  private readonly ports = new Map<number, Far>()

  constructor(private readonly deps: FarPortsDeps) {
    deps.onMachines(() => {
      for (const [place, far] of this.ports) {
        const machine = this.machineAt(place)
        if (far.state === "open" && machine && !deps.online(machine.alias)) void this.look(place)
      }
    })
  }

  machineFor(taskId: string, expected: string | undefined): MachineEntry | null {
    const machine = this.deps.homeOf(taskId)
    if (machine?.alias !== expected)
      throw new BridgeError("MACHINE_UNREACHABLE", "Rove does not know yet which computer this session is on", {
        machine: expected ?? machine?.alias,
      })
    if (machine?.sandbox)
      throw new BridgeError("PORT_UNSUPPORTED", `ports on "${machine.alias}" cannot be opened from here`, {
        machine: machine.alias,
        kind: "sandbox",
      })
    return machine
  }

  pages(taskId: string): PageProbe | null {
    const machine = this.deps.homeOf(taskId)
    if (!machine) return null
    if (machine.sandbox) return { reachable: false }
    let seen = this.answered.get(machine.alias)
    if (!seen) {
      seen = new Map()
      this.answered.set(machine.alias, seen)
    }
    const signal = AbortSignal.timeout(this.deps.lookMs ?? LOOK_MS)
    const probe = async ({ port, url }: Listener) => {
      if (!url.startsWith("http://localhost:")) return undefined
      try {
        const res = await this.fetch(placeOn(machine, port), "/", { headers: { accept: "text/html" }, signal })
        void res.body?.cancel()
        return (res.headers.get("content-type") ?? "").includes("text/html")
      } catch {
        return undefined
      }
    }
    return { reachable: true, probe, seen }
  }

  down(place: number): PortFailure | null {
    const state = this.ports.get(place)?.state
    return !state || state === "open" ? null : state
  }

  missedPage(place: number): void {
    const far = this.at(place)
    far.missed++
    this.tell(far)
  }

  async fetch(place: number, path: string, init: RequestInit): Promise<Response> {
    const far = this.at(place)
    if (far.asking >= AT_ONCE) await new Promise<void>((go) => far.queue.push(go))
    else far.asking++
    try {
      return await this.ask(place, far, path, init)
    } finally {
      const next = far.queue.shift()
      if (next) next()
      else far.asking--
    }
  }

  async socketUrls(place: number, path: string): Promise<string[]> {
    const far = this.at(place)
    const ways = await Promise.all(addressesOf(place, far).map((address) => this.way(place, far, address)))
    const scheme = spotAt(place).tls ? "wss" : "ws"
    return ways.map((way) => `${scheme}+unix://${way.path.replaceAll("\\", "/")}:${path}`)
  }

  look(place: number): Promise<void> {
    const far = this.at(place)
    far.looking ??= this.probe(place, far).finally(() => {
      far.looking = null
    })
    return far.looking
  }

  async watch(place: number, seen: string | undefined, closed: AbortSignal): Promise<PortView> {
    const signal = AbortSignal.any([closed, AbortSignal.timeout(this.deps.watchMs ?? WATCH_MS)])
    const far = this.at(place)
    if (far.state === null || (seen === undefined && far.state !== "open")) await this.look(place)
    while (viewOf(far).seen === seen && !signal.aborted) await this.change(place, far, signal)
    return viewOf(far)
  }

  async untilOpen(place: number, signal: AbortSignal): Promise<void> {
    const far = this.at(place)
    while (far.state !== "open" && !signal.aborted) await this.change(place, far, signal)
  }

  private change(place: number, far: Far, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const again = setInterval(() => {
        if (far.state !== "open") void this.look(place)
      }, this.deps.lookAgainMs ?? LOOK_AGAIN_MS)
      const done = () => {
        clearInterval(again)
        far.watching.delete(done)
        signal.removeEventListener("abort", done)
        resolve()
      }
      far.watching.add(done)
      signal.addEventListener("abort", done)
    })
  }

  private at(place: number): Far {
    let far = this.ports.get(place)
    if (!far) {
      far = {
        state: null,
        address: "127.0.0.1",
        sure: false,
        missed: 0,
        asking: 0,
        looking: null,
        queue: [],
        watching: new Set(),
        forwards: new Map(),
      }
      this.ports.set(place, far)
    }
    return far
  }

  private machineAt(place: number): MachineEntry | undefined {
    return this.deps.machines().find((machine) => machineTag(machine) === spotAt(place).machine)
  }

  private async way(place: number, far: Far, address: string): Promise<PortForward> {
    const machine = this.machineAt(place)
    if (!machine) throw this.fell(place, far, "away")
    const forward = this.deps.forward ?? forwardPort
    const way = await forward(machine.alias, spotAt(place).port, address, () => void this.look(place))
    far.forwards.set(address, way)
    return way
  }

  private async ask(place: number, far: Far, path: string, init: RequestInit): Promise<Response> {
    const repeatable = ["GET", "HEAD"].includes(init.method ?? "GET")
    const tries = addressesOf(place, far).slice(0, far.sure && !repeatable ? 1 : 2)
    let again = repeatable
    for (let address = tries.shift(); address; ) {
      const way = await this.way(place, far, address)
      try {
        const res = await fetch(`${originAt(place)}${path}`, { ...init, ...tlsOf(place), unix: way.path })
        if (address === "::1" || address === "127.0.0.1") far.address = address
        far.sure = true
        this.settle(far, "open")
        return res
      } catch (err) {
        const failure = way.failure()
        if (init.signal?.aborted) throw err
        if (failure === null) {
          if (!again) throw err
          again = false
          continue
        }
        if (failure !== "closed") throw this.fell(place, far, failure)
        address = tries.shift()
      }
    }
    far.sure = false
    throw this.fell(place, far, "closed")
  }

  private async probe(place: number, far: Far): Promise<void> {
    const signal = AbortSignal.timeout(this.deps.lookMs ?? LOOK_MS)
    try {
      const res = await this.fetch(place, "/", { method: "HEAD", redirect: "manual", signal })
      void res.body?.cancel()
    } catch (err) {
      if (err instanceof PortDown) return
      const machine = this.machineAt(place)
      const slow = !signal.aborted || (machine !== undefined && this.deps.online(machine.alias))
      this.settle(far, slow ? "open" : "away")
    }
  }

  private settle(far: Far, state: PortState): void {
    if (far.state === state) return
    far.state = state
    if (state === "away") for (const way of far.forwards.values()) way.drop()
    this.tell(far)
  }

  private fell(place: number, far: Far, state: PortFailure): PortDown {
    this.settle(far, state)
    return new PortDown(state, hostAt(place), this.machineAt(place)?.alias ?? "?")
  }

  private tell(far: Far): void {
    for (const wake of [...far.watching]) wake()
  }
}
