import type { WidgetRow, WidgetsPayload } from "rove-bridge/protocol"
import type { BridgeClient } from "../bridge.ts"
import { type Store, createStore } from "../store.ts"

interface Feed {
  readonly rows: Store<readonly WidgetRow[] | null>
  readonly error: Store<string | null>
  preview(): () => void
  retry(): void
}

const feeds = new WeakMap<BridgeClient, Feed>()

function iosWidgets(): { postMessage(body: string): void } | undefined {
  return Reflect.get(globalThis, "webkit")?.messageHandlers?.widgets
}

export const hasIosWidgets = (): boolean => iosWidgets() !== undefined

export function keptOnPhone(rows: readonly WidgetRow[]) {
  return rows.flatMap((row) =>
    row.id === undefined
      ? []
      : [
          {
            id: row.id,
            title: row.title,
            paused: row.state === "paused",
            ...(row.at === undefined ? {} : { at: row.at, expiresAt: row.expiresAt }),
            ...(row.state === "on" && row.home ? { home: row.home } : {}),
            ...(row.state === "on" && row.lockOn && row.lock ? { lock: row.lock } : {}),
            lockOn: row.lockOn,
          },
        ],
  )
}

export function widgetFeed(client: BridgeClient): Feed {
  const existing = feeds.get(client)
  if (existing) return existing
  const rows = createStore<readonly WidgetRow[] | null>(null)
  const error = createStore<string | null>(null)
  const phone = iosWidgets()
  let previews = 0
  let posted = ""
  const accept = ({ widgets }: WidgetsPayload) => {
    rows.set(widgets)
    error.set(null)
    const body = JSON.stringify(keptOnPhone(widgets))
    if (!phone || body === posted) return
    posted = body
    phone.postMessage(body)
  }
  const follow = () => {
    if (client.conn.get().state !== "open") return
    if (!phone && previews === 0) {
      void client.request("widgets.unsubscribe").catch(() => {})
      return
    }
    client
      .request<WidgetsPayload>("widgets.subscribe", { app: phone !== undefined, preview: previews > 0 })
      .then(accept, (e: unknown) => error.set(e instanceof Error ? e.message : String(e)))
  }
  client.on("widgets", (data) => accept(data as WidgetsPayload))
  client.onOpen(() => {
    if (phone || previews > 0) follow()
  })
  const feed: Feed = {
    rows,
    error,
    retry: follow,
    preview() {
      if (++previews === 1) follow()
      return () => {
        if (--previews === 0) follow()
      }
    },
  }
  feeds.set(client, feed)
  return feed
}

export function followIosWidgets(client: BridgeClient, open: (id: string) => void): () => void {
  if (!hasIosWidgets()) return () => {}
  widgetFeed(client)
  const onTap = (event: Event) => {
    const id = (event as CustomEvent<unknown>).detail
    if (typeof id === "string" && id) open(id)
  }
  window.addEventListener("rove-open-widget", onTap)
  return () => window.removeEventListener("rove-open-widget", onTap)
}
