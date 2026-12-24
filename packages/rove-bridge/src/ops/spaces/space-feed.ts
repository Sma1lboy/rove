import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import type { SpaceActor, SpaceChannels, SpaceRequestName } from "@sma1lboy/rove-daemon/daemon/spaces/contract.ts"
import { spaceErrorOf } from "@sma1lboy/rove-daemon/daemon/spaces/contract.ts"
import { BridgeError } from "../../transport/protocol.ts"

const CHECK_TURN_MS = 9_000

export const SPACE_FEED_CHANNELS = [
  "spaces",
  "space.data",
  "space.sessions",
  "space.runs",
  "space.check",
] as const satisfies readonly (keyof SpaceChannels)[]

type Opened = "space.data" | "space.sessions" | "space.runs"

export interface SpaceOwner {
  readonly device: string
  readonly name: string
}

export interface SpaceSeat {
  draws(): void
  request(name: SpaceRequestName, args: Readonly<Record<string, unknown>>): Promise<unknown>
  close(space: string): void
  leave(): void
}

interface Seated {
  draws: boolean
  readonly open: Set<string>
  readonly send: (event: string, data: unknown) => void
}

async function asBridgeError<T>(asked: Promise<T>): Promise<T> {
  try {
    return await asked
  } catch (err) {
    const known = spaceErrorOf(err)
    throw known ? new BridgeError(known.code, known.message, known.data) : err
  }
}

export class SpaceFeed {
  private readonly seats = new Set<Seated>()
  private readonly checks = new Map<string, () => void>()
  private last: SpaceChannels["spaces"] | null = null

  constructor(
    private readonly client: Pick<DaemonRpcClient, "request">,
    private readonly checkTurnMs = CHECK_TURN_MS,
  ) {}

  join(owner: SpaceOwner, send: Seated["send"]): SpaceSeat {
    const seat: Seated = { draws: false, open: new Set(), send }
    const actor: SpaceActor = { role: "owner", by: { kind: "owner", id: owner.device, name: owner.name } }
    const me = { id: owner.device, name: owner.name, role: "owner" }
    this.seats.add(seat)
    if (this.last) send("spaces", this.last)
    return {
      draws: () => {
        seat.draws = true
      },
      request: async (name, args) => {
        const space = typeof args.space === "string" ? args.space : ""
        if (name === "space.open") seat.open.add(space)
        if (name === "space.report") this.checks.get(`${space}#${args.version}`)?.()
        try {
          const reply = await asBridgeError(this.client.request(name, { ...args, actor }))
          return name === "space.open" ? { ...(reply as object), me } : reply
        } catch (err) {
          if (name === "space.open" && err instanceof BridgeError) seat.open.delete(space)
          throw err
        }
      },
      close: (space) => void seat.open.delete(space),
      leave: () => void this.seats.delete(seat),
    }
  }

  async resync(): Promise<void> {
    const listed = await this.client.request<SpaceChannels["spaces"]>("space.list", {}).catch(() => null)
    if (listed) this.list({ spaces: listed.spaces })
    for (const seat of this.seats) if (seat.open.size > 0) seat.send("space.again", {})
  }

  list(payload: SpaceChannels["spaces"]): void {
    this.last = payload
    for (const seat of this.seats) seat.send("spaces", payload)
  }

  push<Name extends Opened>(channel: Name, payload: SpaceChannels[Name]): void {
    for (const seat of this.seats) if (seat.open.has(payload.space)) seat.send(channel, payload)
  }

  check(ask: SpaceChannels["space.check"]): void {
    const key = `${ask.space}#${ask.version}`
    this.checks.get(key)?.()
    const asked = new Set<Seated>()
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = (): void => {
      clearTimeout(timer)
      if (this.checks.get(key) === stop) this.checks.delete(key)
    }
    const next = (): void => {
      const seat = [...this.seats].reverse().find((one) => one.draws && !asked.has(one))
      if (!seat || asked.size === 2) {
        stop()
        return
      }
      asked.add(seat)
      seat.send("space.check", ask)
      timer = setTimeout(next, this.checkTurnMs)
    }
    this.checks.set(key, stop)
    next()
  }
}

type Listening = Pick<DaemonRpcClient, "request"> & {
  onChannel<Name extends (typeof SPACE_FEED_CHANNELS)[number]>(
    channel: Name,
    hear: (payload: SpaceChannels[Name]) => void,
  ): unknown
}

export function spaceFeedOn(client: Listening): SpaceFeed {
  const feed = new SpaceFeed(client)
  client.onChannel("spaces", (payload) => feed.list(payload))
  for (const channel of ["space.data", "space.sessions", "space.runs"] as const)
    client.onChannel(channel, (payload) => feed.push(channel, payload))
  client.onChannel("space.check", (ask) => feed.check(ask))
  return feed
}
