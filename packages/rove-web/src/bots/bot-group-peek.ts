import type { GroupAround, GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import { useEffect, useRef, useState } from "react"
import { BridgeRequestError } from "../bridge.ts"
import type { AppModel } from "../model.ts"

export interface Peek {
  readonly ref: string
  readonly turns: readonly GroupTurn[]
  readonly older: boolean
  readonly newer: boolean
}

export type Opened = "shown" | "missing" | "failed" | "left" | { readonly thread: string }

export function usePeek(model: AppModel, id: string) {
  const [view, setView] = useState<Peek | null>(null)
  const run = useRef(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: another group, or leaving, drops what was opened
  useEffect(() => {
    setView(null)
    return () => {
      run.current++
    }
  }, [id])
  const ask = (args: Record<string, unknown>) => model.client.request<GroupAround>("bots.groupAround", { id, ...args })
  const open = async (ref: string): Promise<Opened> => {
    const mine = ++run.current
    try {
      const got = await ask({ ref })
      if (run.current !== mine) return "left"
      if (got.thread) return { thread: got.thread }
      setView({ ref, turns: got.turns, older: got.older, newer: got.newer })
      return "shown"
    } catch (err) {
      if (run.current !== mine) return "left"
      return err instanceof BridgeRequestError && /NOT_FOUND|BAD_ARGS/.test(err.code) ? "missing" : "failed"
    }
  }
  const more = async (older: boolean): Promise<boolean> => {
    const edge = older ? view?.turns[0]?.seq : view?.turns.at(-1)?.seq
    if (!edge) return false
    const mine = run.current
    const got = await ask(older ? { before: edge } : { after: edge }).catch(() => null)
    if (!got || run.current !== mine) return false
    setView(
      (now) =>
        now && {
          ...now,
          turns: older ? [...got.turns, ...now.turns] : [...now.turns, ...got.turns],
          ...(older ? { older: got.older } : { newer: got.newer }),
        },
    )
    return true
  }
  const close = () => {
    run.current++
    setView(null)
  }
  return { view, open, more, close }
}
