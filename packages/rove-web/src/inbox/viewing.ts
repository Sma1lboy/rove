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
