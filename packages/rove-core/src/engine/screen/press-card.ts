import type { PtyWriteResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { ScreenMenu } from "../../types/screen-chat.ts"
import { withHostDelivery } from "../session/delivery-lock.ts"
import { type SeenScreen, hostedScreenSeen } from "../session/hosted-screen-readiness.ts"
import type { HostedSessionRpc } from "../session/hosted-session-host.ts"
import { cardId, stateOf, untouched } from "./answer-question.ts"
import { cardName, menuOnScreen } from "./question-card.ts"

const LOOK_MS = 50
const LIMIT_MS = 3_000

export interface CardPress {
  readonly id: string
  readonly keys: string
  readonly option?: number
}

export interface CardSeen {
  readonly id: string | null
  readonly name?: string
}

const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, LOOK_MS))

async function look(rpc: HostedSessionRpc, key: string, protocol: string | undefined) {
  const seen = await hostedScreenSeen(rpc, key)
  const menu = seen && menuOnScreen(protocol, seen.rows)
  return seen && menu ? { seen, menu, id: cardId(menu, seen), name: cardName(menu) } : null
}

export async function readCard(
  rpc: HostedSessionRpc,
  key: string,
  protocol: string | undefined,
  known?: string,
): Promise<CardSeen> {
  const until = Date.now() + LIMIT_MS
  while (Date.now() < until) {
    const now = await look(rpc, key, protocol)
    if (!now) return { id: null }
    if (now.id === known || untouched(now.seen)) return { id: now.id, name: now.name }
    await pause()
  }
  return { id: null }
}

const write = (rpc: HostedSessionRpc, key: string, seen: SeenScreen, data: string): Promise<PtyWriteResult> =>
  seen.handAt === undefined
    ? rpc.request<PtyWriteResult>("pty.write", { key, data })
    : rpc.request<PtyWriteResult>("pty.writeIf", { key, data, offset: seen.offset, inputAt: seen.inputAt })

export async function pressCard(
  rpc: HostedSessionRpc,
  key: string,
  protocol: string | undefined,
  press: CardPress,
): Promise<CardSeen & { readonly pressed: boolean }> {
  const changedFrom = async (menu: ScreenMenu, handAt: number | undefined): Promise<CardSeen> => {
    const until = Date.now() + LIMIT_MS
    while (Date.now() < until) {
      const now = await look(rpc, key, protocol)
      if (!now || now.seen.handAt !== handAt) break
      if (stateOf(now.menu) !== stateOf(menu)) return { id: now.id, name: now.name }
      await pause()
    }
    return { id: null }
  }
  return withHostDelivery(key, async () => {
    const until = Date.now() + LIMIT_MS
    while (Date.now() < until) {
      const now = await look(rpc, key, protocol)
      if (now?.id !== press.id) return { pressed: false, id: null }
      const { seen, menu } = now
      const data = press.option === undefined ? press.keys : (menu.options[press.option]?.keys ?? press.keys)
      const sent = await write(rpc, key, seen, data)
      if (sent.written === false) continue
      return { pressed: true, ...(await changedFrom(menu, sent.handAt)) }
    }
    return { pressed: false, id: null }
  })
}
