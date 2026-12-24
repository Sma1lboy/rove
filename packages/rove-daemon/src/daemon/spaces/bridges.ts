import { randomUUID } from "node:crypto"
import {
  type SpaceAskOp,
  type SpaceChannels,
  SpaceError,
  type SpaceLinkRole,
  type SpaceRelay,
  type SpaceRequests,
} from "@sma1lboy/rove-mod-sdk/contract"

export type LiveLinks = SpaceRequests["space.links"]["in"]["links"]

export interface Bridge {
  readonly client: number
  readonly web: string
  readonly relay?: SpaceRelay
  readonly sharing: boolean
  readonly links: LiveLinks
  readonly ask: (payload: SpaceChannels["space.ask"]) => void
}

interface Waiting {
  readonly bridge: string
  readonly resolve: (out: unknown) => void
  readonly reject: (err: Error) => void
  readonly timer: ReturnType<typeof setTimeout>
}

const noWeb = () => new SpaceError("SPACE_NO_WEB", "the web page is not running; start it with `rove --web`")

export class SpaceBridges {
  private readonly bridges = new Map<string, Bridge>()
  private readonly waiting = new Map<string, Waiting>()

  constructor(private readonly answerMs = 30_000) {}

  announce(id: string, bridge: Bridge, gone: AbortSignal | undefined): void {
    const known = this.bridges.get(id)
    if (gone?.aborted) return
    this.bridges.set(id, bridge)
    if (known?.client === bridge.client) return
    gone?.addEventListener("abort", () => this.leave(id, bridge.client), { once: true })
  }

  private leave(id: string, client: number): void {
    if (this.bridges.get(id)?.client !== client) return
    this.bridges.delete(id)
    for (const [ask, waiting] of this.waiting) if (waiting.bridge === id) this.settle(ask)?.reject(noWeb())
  }

  private get first(): [string, Bridge] | undefined {
    const all = [...this.bridges]
    return all.find(([, { sharing }]) => sharing) ?? all[0]
  }

  get web(): string | undefined {
    return this.first?.[1].web
  }

  get relay(): SpaceRelay | undefined {
    return this.first?.[1].relay
  }

  isBridge(client: number): boolean {
    return [...this.bridges.values()].some((bridge) => bridge.client === client)
  }

  operated(space: string): boolean {
    return [...this.bridges.values()].some(({ links }) =>
      links.some((link) => link.space === space && link.role === "operate"),
    )
  }

  request(op: SpaceAskOp, input: { readonly space: string; readonly role?: SpaceLinkRole }): Promise<unknown> {
    const [bridge, asked] = this.first ?? []
    if (!bridge || !asked) return Promise.reject(noWeb())
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.settle(id)?.reject(new Error("the web page did not answer in time")),
        this.answerMs,
      )
      timer.unref?.()
      this.waiting.set(id, { bridge, resolve, reject, timer })
      asked.ask({ bridge, id, op, in: input })
    })
  }

  answer(answer: SpaceRequests["space.answer"]["in"], client: number): void {
    if (this.waiting.get(answer.id)?.bridge !== answer.bridge) return
    if (this.bridges.get(answer.bridge)?.client !== client) return
    const waiting = this.settle(answer.id)
    if (!answer.error) waiting?.resolve(answer.out)
    else waiting?.reject(Object.assign(new Error(answer.error.message), { data: answer.error.data }))
  }

  private settle(id: string): Waiting | undefined {
    const waiting = this.waiting.get(id)
    this.waiting.delete(id)
    clearTimeout(waiting?.timer)
    return waiting
  }

  close(): void {
    for (const id of [...this.waiting.keys()]) this.settle(id)?.reject(noWeb())
  }
}
