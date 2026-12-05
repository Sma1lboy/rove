import type { ChatConnector, ChatConnectorContext } from "@sma1lboy/rove-core/connectors/chat-connector.ts"
import type { WeixinBridge } from "./bridge.ts"
import { WeixinStore } from "./store.ts"

const ACCOUNT_RECHECK_MS = 5_000

export function createWeixinConnector(store = new WeixinStore(), recheckMs = ACCOUNT_RECHECK_MS): ChatConnector {
  let bridge: WeixinBridge | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let stopped = false

  async function activate(ctx: ChatConnectorContext): Promise<void> {
    const [{ RoveDaemonClient }, { startWeixinBridge }, { createRoveOps }] = await Promise.all([
      import("@sma1lboy/rove-daemon/client"),
      import("./bridge.ts"),
      import("./ops.ts"),
    ])
    const client = new RoveDaemonClient(ctx.socketPath)
    try {
      await client.connect()
    } catch (err) {
      ctx.log("weixin", `could not reach the daemon socket: ${err instanceof Error ? err.message : String(err)}`)
      return
    }
    if (stopped) {
      client.close()
      return
    }
    bridge = startWeixinBridge({
      store,
      ops: createRoveOps(client),
      log: (event, message) => ctx.log(event, message),
      onUnbound: () => ctx.keepAliveChanged(),
    })
  }

  return {
    async start(ctx: ChatConnectorContext) {
      if (store.readAccount()) return activate(ctx)
      timer = setInterval(() => {
        if (!store.readAccount()) return
        if (timer) clearInterval(timer)
        timer = null
        void activate(ctx)
      }, recheckMs)
      timer.unref?.()
    },
    stop: () => {
      stopped = true
      if (timer) clearInterval(timer)
      bridge?.stop()
    },
    keepAlive: () => bridge?.isBound() ?? false,
  }
}
