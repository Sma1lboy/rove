import type { ServerWebSocket } from "bun"
import { sendFrame } from "../transport/peer.ts"
import { BridgeError, optBool, pushEvent, str } from "../transport/protocol.ts"
import type { BridgeDeps, Conn } from "../transport/server-types.ts"
import type { WidgetRow, WidgetsPayload } from "./row.ts"

const SUB = "widgets"

export async function widgetOp(
  deps: Pick<BridgeDeps, "widgets">,
  ws: ServerWebSocket<Conn>,
  op: string,
  a: Readonly<Record<string, unknown>>,
): Promise<WidgetsPayload | Record<string, never>> {
  const hub = deps.widgets
  if (!hub) throw new BridgeError("UNAVAILABLE", "this bridge runs no widgets")
  const { credential, transcriptSubs: subs } = ws.data
  switch (op) {
    case "widgets.subscribe": {
      const { rows, stop } = hub.subscribe({
        device: credential,
        app: optBool(a, "app"),
        preview: optBool(a, "preview"),
        send: (widgets: readonly WidgetRow[]) => void sendFrame(ws, pushEvent("widgets", { widgets })),
      })
      subs.get(SUB)?.()
      subs.set(SUB, stop)
      return { widgets: rows }
    }
    case "widgets.unsubscribe":
      subs.get(SUB)?.()
      subs.delete(SUB)
      return {}
    case "widgets.allow": {
      const ask = a.ask
      if (!Array.isArray(ask) || !ask.every((name): name is string => typeof name === "string"))
        throw new BridgeError("BAD_ARGS", "ask must be a list of field names")
      hub.allow(credential, str(a, "widget"), { scope: str(a, "scope"), ask, lock: optBool(a, "lock") })
      return {}
    }
    case "widgets.stop":
      hub.stop(credential, str(a, "widget"))
      return {}
    case "widgets.refresh":
      await hub.refresh(str(a, "widget"))
      return {}
    default:
      throw new BridgeError("UNKNOWN_OP", `unknown op: ${op}`)
  }
}
