import type { SpaceInfo, SpaceMe, SpaceRoomHello, SpaceRoomOps } from "@sma1lboy/rove-mod-sdk/contract"
import { BridgeClient, BridgeRequestError } from "../../bridge.ts"
import { type Store, createStore } from "../../store.ts"

const TICKET_KEY = "rove.space.ticket"
const LARGE = new Set(["space.open", "space.file"])
const WAIT_MS = 1_000

const pause = (ms: number): Promise<void> => new Promise((go) => setTimeout(go, ms))
const waitOf = (err: unknown): number | null => {
  if (!(err instanceof BridgeRequestError) || err.code !== "SPACE_SLOW_DOWN") return null
  const { retryMs } = err.detail ?? {}
  return typeof retryMs === "number" && retryMs > 0 ? retryMs : WAIT_MS
}

export class GuestSpaceClient extends BridgeClient {
  readonly info: Store<SpaceInfo | null> = createStore<SpaceInfo | null>(null)
  readonly me: Store<SpaceMe | null> = createStore<SpaceMe | null>(null)
  private enterAs: (name: string) => void = () => {}
  private readonly name = new Promise<string>((given) => {
    this.enterAs = given
  })
  private joined: Promise<void> = Promise.resolve()
  private isIn = false

  constructor(url: string, token: string) {
    super(url, token)
    super.onOpen(() => {
      this.isIn = false
      this.joined = this.join()
      this.joined.catch(() => {})
    })
    this.on("spaces", (data) => this.info.set((data as { spaces: SpaceInfo[] }).spaces[0] ?? null))
  }

  get room(): SpaceRoomHello["space"] | null {
    return (this.conn.get().hello as Partial<SpaceRoomHello> | null)?.space ?? null
  }

  enter(name: string): void {
    this.enterAs(name)
  }

  override onOpen(hook: () => void): () => void {
    let on = true
    const off = super.onOpen(() => {
      if (this.isIn) return hook()
      this.joined.then(
        () => on && hook(),
        () => {},
      )
    })
    return () => {
      on = false
      off()
    }
  }

  override async request<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
    if (!LARGE.has(op)) return super.request<T>(op, args)
    for (;;) {
      try {
        const said = await super.request<T>(op, args)
        if (op === "space.open") this.info.set((said as { info: SpaceInfo }).info)
        return said
      } catch (err) {
        const wait = waitOf(err)
        if (wait === null) throw err
        await pause(wait)
      }
    }
  }

  protected override answered(op: string, id: number): void {
    if (LARGE.has(op)) super.request("space.got", { id }).catch(() => {})
  }

  private async join(): Promise<void> {
    const name = await this.name
    const ticket = localStorage.getItem(TICKET_KEY) ?? undefined
    for (;;) {
      try {
        const said = await super.request<SpaceRoomOps["space.join"]["out"]>("space.join", { name, ticket })
        localStorage.setItem(TICKET_KEY, said.ticket)
        this.me.set(said.me)
        this.isIn = true
        return
      } catch (err) {
        const wait = waitOf(err)
        if (wait === null) throw err
        await pause(wait)
      }
    }
  }
}
