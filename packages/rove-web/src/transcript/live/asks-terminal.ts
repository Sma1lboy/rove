import { useEffect } from "react"
import type { AppModel } from "../../model.ts"
import { createStore, useSelector } from "../../store.ts"
import type { ReadReply } from "../transcript-data.ts"

const LOOK_MS = 1500
const KEY = "rove.web.asksTerminal"

type Asks = Readonly<Record<string, "asks" | "unread">>

function kept(): Asks {
  try {
    return JSON.parse(globalThis.sessionStorage?.getItem(KEY) ?? "{}") ?? {}
  } catch {
    return {}
  }
}

export const asksTerminal = createStore<Asks>(kept())
asksTerminal.subscribe(() => {
  try {
    globalThis.sessionStorage?.setItem(KEY, JSON.stringify(asksTerminal.get()))
  } catch {}
})

export function noteTerminal(
  taskId: string,
  { source, terminal, waits, said }: Pick<ReadReply, "source" | "terminal" | "waits" | "said">,
): void {
  const before = asksTerminal.get()[taskId]
  const undecided = source === "terminal" && terminal?.live !== false && said === undefined
  const now = waits === "setup" ? "asks" : said ? "unread" : undecided ? before : undefined
  if (now === before) return
  const { [taskId]: _, ...rest } = asksTerminal.get()
  asksTerminal.set(now ? { ...rest, [taskId]: now } : rest)
}

export function leadToTerminal(taskId: string): void {
  asksTerminal.set({ ...asksTerminal.get(), [taskId]: "asks" })
}

export function useAnswerSeen(model: AppModel, taskId: string | undefined): void {
  const asks = useSelector(asksTerminal, (all) => (taskId ? all[taskId] : undefined))
  useEffect(() => {
    if (!asks || !taskId) return
    const timer = setInterval(() => {
      model.client.request<ReadReply>("output.read", { taskId }).then(
        (reply) => noteTerminal(taskId, reply),
        () => {},
      )
    }, LOOK_MS)
    return () => clearInterval(timer)
  }, [model, taskId, asks])
}
