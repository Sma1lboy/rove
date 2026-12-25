import { randomUUID } from "node:crypto"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import { type SpaceChannels, type SpaceRelay, spaceErrorOf } from "@sma1lboy/rove-mod-sdk/contract"
import type { GuestNews } from "../../auth/spaces/guest-view.ts"
import type { SpaceLinks } from "../../auth/spaces/space-links.ts"
import type { BridgeArgs } from "../../cli-args.ts"

const LOOPBACK = /^(127\.|localhost$|::1$)/
export const EVERY_INTERFACE = ["0.0.0.0", "::"]

export function webAddress(args: Pick<BridgeArgs, "hosts" | "publicHost" | "cloudflare">, port: number): string {
  if (args.cloudflare && args.publicHost) return `https://${args.publicHost}`
  const everywhere = args.hosts.some((host) => EVERY_INTERFACE.includes(host))
  const host = args.hosts.find((name) => LOOPBACK.test(name)) ?? (everywhere ? "127.0.0.1" : args.hosts[0])
  return `http://${host?.includes(":") ? `[${host}]` : host}:${port}`
}

export class SpacePresence {
  private readonly bridge = randomUUID()
  private web: string | null = null
  private relay: () => SpaceRelay | undefined = () => undefined
  private links: SpaceLinks | undefined
  private telling: Promise<void> = Promise.resolve()

  constructor(
    readonly client: Pick<DaemonRpcClient, "request">,
    private readonly log: (line: string) => void = console.error,
  ) {}

  answerAt(web: string, relay = this.relay): Promise<void> {
    this.web = web
    this.relay = relay
    return this.announce()
  }

  serve(links: SpaceLinks): void {
    this.links = links
  }

  hear(news: GuestNews): void {
    this.links?.hear(news)
  }

  async asked(ask: SpaceChannels["space.ask"]): Promise<void> {
    if (ask.bridge !== this.bridge) return
    const answer = { bridge: this.bridge, id: ask.id }
    try {
      if (!this.links) throw new Error("another `rove --web` on this computer keeps the links; share from that one")
      const out = await this.links.answer(ask)
      await this.client.request("space.answer", { ...answer, out })
    } catch (err) {
      const error = { message: errorMessage(err), data: spaceErrorOf(err)?.data }
      await this.client.request("space.answer", { ...answer, error }).catch(() => {})
    }
  }

  tell(): Promise<void> {
    const said = this.telling.then(async () => {
      if (this.web === null) throw new Error("the web page is not up yet")
      await this.client.request("space.links", {
        bridge: this.bridge,
        web: this.web,
        relay: this.relay(),
        sharing: this.links !== undefined,
        links: this.links?.live() ?? [],
      })
    })
    this.telling = said.catch(() => {})
    return said
  }

  async announce(): Promise<void> {
    if (this.web === null) return
    try {
      await this.tell()
      this.links?.connected()
    } catch (err) {
      this.links?.hangUp()
      this.log(`[rove-bridge] spaces: the daemon was not told where this page is: ${errorMessage(err)}`)
    }
  }
}
