import { endWake } from "../../bots/home/raised.ts"
import { saysQuiet } from "../../bots/quiet.ts"
import type { HostTurnState } from "./host-runtime.ts"
import type { HeadlessHost } from "./live.ts"

export function watchWake(
  host: HeadlessHost,
  turn: Pick<HostTurnState, "since">,
  botId: string,
): { readonly host: HeadlessHost; readonly ownerWrote: () => void } {
  let said: string | null = null
  let owner = false
  return {
    ownerWrote: () => {
      owner = true
    },
    host: {
      ...host,
      settle: (text) => {
        if (said === null && text.trim() && !saysQuiet(text)) said = text
        host.settle(text)
      },
      turnEnd: (error) => {
        const { since } = turn
        const [told, joined] = [said, owner]
        said = null
        owner = false
        host.turnEnd(error)
        if (since === 0) return
        if (turn.since === since) turn.since = 0
        if (joined && told !== null) return
        try {
          endWake(botId, since, told)
        } catch {}
      },
    },
  }
}
