import type { SpaceRunReply } from "@sma1lboy/rove-mod-sdk/contract"
import type { BridgeClient } from "../bridge.ts"
import { type Store, createStore } from "../store.ts"

type Params = Readonly<Record<string, unknown>>
type Confirm = Extract<SpaceRunReply, { state: "confirm" }>
const DECLINED = { state: "declined" } as const

export interface Asking {
  readonly id: number
  readonly said: Confirm
  readonly confirm: (always: boolean) => Promise<void>
  readonly cancel: () => void
}

export class RunAsks {
  readonly asking: Store<Asking | null> = createStore<Asking | null>(null)
  private count = 0

  constructor(
    private readonly client: Pick<BridgeClient, "request">,
    private readonly space: string,
  ) {}

  async run(job: string, given: Params): Promise<unknown> {
    if (this.asking.get()) return DECLINED
    const press = { space: this.space, job, params: structuredClone(given) }
    /* act-ok: 3 waits for the host run confirmation */
    const said = await this.client.request<SpaceRunReply>("space.run", press)
    if (said.state !== "confirm") return said
    return this.asking.get() ? DECLINED : this.ask(press, said)
  }

  private ask(press: { readonly space: string; readonly job: string }, said: Confirm): Promise<unknown> {
    return new Promise((resolve, reject) => {
      let settled = false
      const settle = (done: () => void): void => {
        if (settled) return
        settled = true
        this.asking.set(null)
        done()
      }
      this.count += 1
      this.asking.set({
        id: this.count,
        said,
        cancel: () => settle(() => resolve(DECLINED)),
        confirm: async (always) => {
          /* act-ok: 4 confirm dialog runs the allowed job */
          if (always) await this.client.request("space.allow", { space: press.space, job: press.job, allowed: true })
          if (settled) return
          /* act-ok: 3 waits for the host run confirmation */
          const ran = this.client.request<SpaceRunReply>("space.run", { ...press, confirmed: true })
          settle(() => ran.then(resolve, reject))
        },
      })
    })
  }

  stop(): void {
    this.asking.get()?.cancel()
  }
}
