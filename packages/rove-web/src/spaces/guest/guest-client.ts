import type { SpaceInfo, SpaceMe, SpaceRoomHello, SpaceRoomOps } from "@sma1lboy/rove-mod-sdk/contract"
import { BridgeClient, BridgeRequestError } from "../../bridge.ts"
import { currentComputer } from "../../machines/computers.ts"
import { type Store, createStore } from "../../store.ts"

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
  readonly ended = createStore(false)
  readonly gone = createStore(false)
  readonly fullUntil: Store<number | null> = createStore<number | null>(null)
  private enterAs: (name: string) => void = () => {}
  private readonly name = new Promise<string>((given) => {
    this.enterAs = given
  })
  readonly refused: Store<string | null> = createStore<string | null>(null)
  private readonly hooks = new Set<() => void>()
  private turn = 0
  private isIn = false

  constructor(url: string, token: string) {
    super(url, token)
    super.onOpen(() => this.comeIn())
    this.on("guest.ended", () => this.ended.set(true))
    this.on("spaces", (data) => {
      const [info] = (data as { spaces: SpaceInfo[] }).spaces
      if (info) this.info.set(info)
      this.gone.set(!info)
    })
  }

  get room(): SpaceRoomHello["space"] | null {
    return (this.conn.get().hello as Partial<SpaceRoomHello> | null)?.space ?? null
  }

  enter(name: string): void {
    this.enterAs(name)
  }

  comeIn(): void {
    this.isIn = false
    this.refused.set(null)
    this.fullUntil.set(null)
    void this.join(++this.turn)
  }

  override onOpen(hook: () => void): () => void {
    this.hooks.add(hook)
    if (this.isIn && this.conn.get().state === "open") hook()
    return () => this.hooks.delete(hook)
  }

  override async request<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
    if (!LARGE.has(op)) return super.request<T>(op, args)
    for (;;) {
      try {
        const said = await super.request<T>(op, args)
        if (op === "space.open") {
          this.info.set((said as { info: SpaceInfo }).info)
          this.gone.set(false)
        }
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

  private async join(turn: number): Promise<void> {
    const name = await this.name
    const { room } = this
    const key = `rove.space.ticket:${currentComputer()?.code ?? ""}`
    while (turn === this.turn) {
      const ticket = localStorage.getItem(key) ?? undefined
      try {
        const said = await super.request<SpaceRoomOps["space.join"]["out"]>("space.join", { name, ticket })
        if (turn !== this.turn) return
        localStorage.setItem(key, said.ticket)
        this.me.set(said.me)
        return this.enterRoom()
      } catch (err) {
        if (turn !== this.turn || (err as { code?: string }).code === "NOT_CONNECTED") return
        const wait = waitOf(err)
        if (wait === null) return this.refused.set(err instanceof Error ? err.message : String(err))
        if (room?.role === "view") return this.enterRoom()
        this.fullUntil.set(Date.now() + wait)
        await pause(wait)
      }
    }
  }

  private enterRoom(): void {
    this.isIn = true
    this.fullUntil.set(null)
    for (const hook of [...this.hooks]) hook()
  }
}
