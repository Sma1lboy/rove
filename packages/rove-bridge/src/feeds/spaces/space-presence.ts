import { randomUUID } from "node:crypto"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import type { SpaceChannels } from "@sma1lboy/rove-daemon/daemon/spaces/contract.ts"
import type { BridgeArgs } from "../../cli-args.ts"

const LOOPBACK = /^(127\.|localhost$|::1$)/
const EVERY_INTERFACE = ["0.0.0.0", "::"]

export function webAddress(args: Pick<BridgeArgs, "hosts" | "publicHost" | "cloudflare">, port: number): string {
  if (args.cloudflare && args.publicHost) return `https://${args.publicHost}`
  const everywhere = args.hosts.some((host) => EVERY_INTERFACE.includes(host))
  const host = args.hosts.find((name) => LOOPBACK.test(name)) ?? (everywhere ? "127.0.0.1" : args.hosts[0])
  return `http://${host?.includes(":") ? `[${host}]` : host}:${port}`
}

export class SpacePresence {
  private readonly bridge = randomUUID()
  private web: string | null = null

  constructor(
    private readonly client: Pick<DaemonRpcClient, "request">,
    private readonly log: (line: string) => void = console.error,
  ) {}

  answerAt(web: string): Promise<void> {
    this.web = web
    return this.announce()
  }

  async refuse(ask: SpaceChannels["space.ask"]): Promise<void> {
    if (ask.bridge !== this.bridge) return
    const error = { message: "this version of Rove cannot share a space yet" }
    await this.client.request("space.answer", { bridge: this.bridge, id: ask.id, error }).catch(() => {})
  }

  async announce(): Promise<void> {
    if (this.web === null) return
    try {
      await this.client.request("space.links", { bridge: this.bridge, web: this.web, links: [] })
    } catch (err) {
      this.log(`[rove-bridge] spaces: the daemon was not told where this page is: ${errorMessage(err)}`)
    }
  }
}
