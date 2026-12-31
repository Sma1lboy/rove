import { cardName } from "@sma1lboy/rove-core/engine/screen/question-card.ts"
import type { ScreenMenu } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { useCallback, useEffect, useRef } from "react"
import { type BridgeClient, BridgeRequestError } from "../../bridge.ts"

const AGAIN_MS = 400

interface CardReply {
  readonly id: string | null
  readonly name?: string
  readonly pressed?: boolean
}

export class CardGone extends Error {}

export function useCardPress(o: {
  client: BridgeClient
  stream: string | null
  protocol: string | undefined
  menu: ScreenMenu | null
}): (keys: string) => Promise<void> {
  const { client, stream, protocol, menu } = o
  const shown = menu && JSON.stringify(menu)
  const card = useRef({
    id: null as string | null,
    name: undefined as string | undefined,
    open: false,
    unguarded: false,
    mine: Promise.resolve(),
    flying: 0,
    turn: 0,
  })

  const read = useCallback(
    async (known: string | null) => {
      const now = card.current
      const turn = ++now.turn
      while (stream && now.open && turn === now.turn) {
        const reply = await client
          .request<CardReply>("term.card", { stream, protocol, ...(known ? { id: known } : {}) })
          .catch((err: unknown) => {
            now.unguarded = err instanceof BridgeRequestError && err.code === "UNKNOWN_OP"
            return { id: null, name: undefined }
          })
        if (turn !== now.turn) return
        now.id = reply.id
        now.name = reply.name
        if (reply.id !== null || now.unguarded) return
        await new Promise((resolve) => setTimeout(resolve, AGAIN_MS))
      }
    },
    [client, stream, protocol],
  )

  useEffect(() => {
    const now = card.current
    now.open = shown !== null
    if (shown === null) now.id = null
    else if (now.flying === 0) void read(now.id)
    return () => void now.turn++
  }, [shown, read])

  return useCallback(
    (keys) => {
      const now = card.current
      if (!stream || (now.id === null && now.flying === 0 && !now.unguarded)) return Promise.reject(new CardGone())
      const option = menu?.options.findIndex((one) => one.keys === keys) ?? -1
      now.flying++
      const press = now.mine.then(async () => {
        try {
          if (now.unguarded) return void (await client.request("term.input", { stream, data: keys }))
          const { id } = now
          if (id === null || !menu || now.name !== cardName(menu)) throw new CardGone()
          now.id = null
          const at = option === -1 ? {} : { option }
          const reply = await client.request<CardReply>("term.card", { stream, protocol, id, keys, ...at })
          now.id = reply.id
          now.name = reply.name
          if (!reply.pressed) throw new CardGone()
        } finally {
          now.flying--
          if (now.flying === 0 && now.id === null && !now.unguarded) void read(null)
        }
      })
      now.mine = press.catch(() => {})
      return press
    },
    [client, stream, protocol, menu, read],
  )
}
