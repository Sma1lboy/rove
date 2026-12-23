import { adoptLegacyConnector } from "@sma1lboy/rove-core/connectors/bot-entry.ts"
import type { ChatConnector, ChatConnectorContext } from "@sma1lboy/rove-core/connectors/chat-connector.ts"
import { trackConnectorHealth } from "@sma1lboy/rove-core/connectors/health.ts"
import { recordInbound } from "@sma1lboy/rove-core/connectors/inbound-log.ts"
import type { WeixinBridge } from "./bridge.ts"
import { WeixinStore } from "./store.ts"

const ACCOUNT_RECHECK_MS = 5_000
const FAULT_GRACE_MS = 50_000

export function createWeixinConnector(store = new WeixinStore(), recheckMs = ACCOUNT_RECHECK_MS): ChatConnector {
  let bridge: WeixinBridge | null = null
  let daemonClient: { close(): void } | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let activating = false
  let stopped = false

  async function activate(ctx: ChatConnectorContext): Promise<void> {
    if (activating || bridge || stopped) return
    activating = true
    try {
      const [{ RoveDaemonClient }, { startWeixinBridge }, { createRoveOps }] = await Promise.all([
        import("@sma1lboy/rove-daemon/client/index.ts"),
        import("./bridge.ts"),
        import("./ops.ts"),
      ])
      const client = new RoveDaemonClient(ctx.socketPath)
      try {
        await client.connect()
      } catch (err) {
        client.close()
        ctx.log("weixin", `could not reach the daemon socket: ${err instanceof Error ? err.message : String(err)}`)
        return
      }
      if (stopped) {
        client.close()
        return
      }
      daemonClient = client
      const account = store.readAccount()
      if (account && account.bot === undefined) {
        const bot = await adoptLegacyConnector(client, "weixin", account.legacyTaskId)
        store.writeAccount({ ...account, bot })
        ctx.log("weixin", bot ? `messages now go to the bot "${bot}"` : "no bot to hand messages to")
      }
      bridge = startWeixinBridge({
        store,
        ops: createRoveOps(client),
        log: (event, message) => ctx.log(event, message),
        record: recordInbound,
        health: trackConnectorHealth((health) => ctx.health?.(health), FAULT_GRACE_MS),
        onUnbound: () => ctx.keepAliveChanged(),
      })
      if (timer) {
        clearInterval(timer)
        timer = null
      }
    } finally {
      activating = false
    }
  }

  return {
    async start(ctx: ChatConnectorContext) {
      if (store.readAccount()) {
        await activate(ctx)
        if (bridge || stopped) return
      }
      timer = setInterval(() => {
        if (!store.readAccount()) return
        void activate(ctx)
      }, recheckMs)
      timer.unref?.()
    },
    stop: () => {
      stopped = true
      if (timer) {
        clearInterval(timer)
        timer = null
      }
      bridge?.stop()
      daemonClient?.close()
      daemonClient = null
    },
    keepAlive: () => bridge?.isBound() ?? false,
  }
}
