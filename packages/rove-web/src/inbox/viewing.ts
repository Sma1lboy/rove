import type { BridgeClient } from "../bridge.ts"
import { attended } from "./attended.ts"

const NOTHING_SHOWN = JSON.stringify({ taskId: null, attended: false })

export class ViewingReport {
  private sent = NOTHING_SHOWN

  constructor(private readonly client: Pick<BridgeClient, "request">) {}

  reset(): void {
    this.sent = NOTHING_SHOWN
  }

  saysAway(): boolean {
    return this.sent.endsWith('"attended":false}')
  }

  send(task: object | null, leaving: boolean): void {
    const shown = { ...(task ?? { taskId: null }), attended: !leaving && attended() }
    const key = JSON.stringify(shown)
    if (key === this.sent) return
    this.sent = key
    void this.client.request("ui.viewing", shown).catch(() => {
      if (this.sent === key) this.reset()
    })
  }
}

const OWNER_ACTIVE_EVERY_MS = 60_000
let reportOwner: (() => void) | null = null

export const ownerActed = (): void => reportOwner?.()

export function watchOwner(client: Pick<BridgeClient, "request" | "conn">, now: () => number = Date.now): () => void {
  let sent = Number.NEGATIVE_INFINITY
  const report = () => {
    if (now() - sent < OWNER_ACTIVE_EVERY_MS || client.conn.get().state !== "open") return
    sent = now()
    void client.request("owner.active", {}).catch(() => {})
  }
  const acted = (event: Event) => {
    if (event.isTrusted) report()
  }
  reportOwner = report
  for (const kind of ["pointerdown", "keydown"] as const) window.addEventListener(kind, acted, true)
  return () => {
    if (reportOwner === report) reportOwner = null
    for (const kind of ["pointerdown", "keydown"] as const) window.removeEventListener(kind, acted, true)
  }
}
