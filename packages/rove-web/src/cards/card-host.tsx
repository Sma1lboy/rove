import type { DraftVia } from "@sma1lboy/rove-core/cards/cards.ts"
import { type ReactNode, createContext, useContext, useEffect, useMemo, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { botTab, chatsAsBot } from "../bots/bots.ts"
import { botFaces } from "../bots/face/face-cache.ts"
import type { Probe } from "../connectors/connectors-github.ts"
import { requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { deliver } from "../transcript/outbox-store.ts"

export interface CardHost {
  readonly send: (text: string) => Promise<unknown>
  readonly connected: (via: DraftVia) => boolean
  readonly name: string
}

export const CardOpen = createContext(true)

const Host = createContext<CardHost | null>(null)

export const useCardHost = (): CardHost | null => useContext(Host)

export function CardHostFor({
  model,
  task,
  tabId,
  children,
}: { model: AppModel; task: TaskRow; tabId: string | undefined; children: ReactNode }) {
  const bot = chatsAsBot(task)
  const off = useStore(botFaces)[task.id]?.off
  const [on, setOn] = useState<readonly string[]>([])
  useEffect(() => {
    if (!bot) return
    let live = true
    void Promise.all([
      requestRemembered<{ connectors: readonly { id: string; connected: boolean; botTaskId?: string }[] }>(
        model.client,
        "connectors.chat",
      ).then(
        (reply) => reply.connectors.filter((row) => row.connected && row.botTaskId === task.id).map((row) => row.id),
        () => [],
      ),
      requestRemembered<Probe>(model.client, "github.status", {}).then(
        (probe) => (probe.status?.account ? ["github"] : []),
        () => [],
      ),
    ]).then((lists) => live && setOn(lists.flat()))
    return () => {
      live = false
    }
  }, [bot, model, task.id])
  const host = useMemo<CardHost | null>(
    () =>
      bot
        ? {
            send: async (text) => {
              const result = await deliver(model, task.id, tabId ?? botTab([]), text, false)
              if (!result.delivered && !result.queued && !result.followUp) throw new Error(result.reason)
            },
            connected: (via) => on.includes(via) && !off?.includes(via),
            name: task.title,
          }
        : null,
    [bot, model, task.id, task.title, tabId, on, off],
  )
  return <Host.Provider value={host}>{children}</Host.Provider>
}
