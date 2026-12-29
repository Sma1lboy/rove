import { useCallback, useMemo } from "react"
import { openOnChat } from "../../blocks/block-legacy.ts"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { pickNarrowView } from "../../panels/panel-layout.ts"
import { toast } from "../../ui.ts"
import type { Entry } from "../transcript-data.ts"
import { type LargeFiles, codeOf, largeNames, rewindError } from "./rewind-data.ts"
import { backInComposer } from "./set-aside.ts"

export interface ForkReply {
  readonly taskId: string
  readonly tabId: string
  readonly text?: string
  readonly files: "then" | "now" | "shared"
  readonly large?: LargeFiles
  readonly conversation: { readonly available: boolean }
  readonly started: boolean
  readonly reason?: string
}

export function forkPoints(entries: readonly Entry[], live: boolean): ReadonlyMap<number, string> {
  const points = new Map<number, string>()
  let turn: string | undefined
  let reply: number | undefined
  const close = () => {
    if (reply !== undefined && turn !== undefined && !turn.startsWith("@")) points.set(reply, turn)
    reply = undefined
  }
  for (const entry of entries) {
    const opens = entry.ref ?? entry.turn
    if (opens !== undefined) {
      close()
      turn = opens
      if (entry.ref) points.set(entry.index, entry.ref)
    } else if (entry.role === "assistant" && entry.text !== "") reply = entry.index
  }
  if (!live) close()
  return points
}

export function forkNote(reply: ForkReply): string {
  const notes = [t("rewind.forked")]
  if (!reply.conversation.available) notes.push(t("rewind.forkEmpty"))
  if (reply.files !== "then") notes.push(t(reply.files === "now" ? "rewind.forkNow" : "rewind.forkShared"))
  if (reply.large) notes.push(t("rewind.forkLarge", { names: largeNames(reply.large) }))
  return notes.join(" ")
}

function forkError(err: unknown): string {
  const code = codeOf(err)
  if (code === "NOT_CONNECTED" || code === "MACHINE_NO_ANSWER") return t("rewind.forkUnsure")
  if (code === "TASK_BUSY") return t("rewind.forkBusy")
  if (code === "ENGINE_UNSUPPORTED" || code === "EARLIER_ENGINE") return t("rewind.forkCannot")
  return rewindError(err)
}

const making = new Set<string>()

export function useForks(o: {
  model: AppModel
  taskId: string
  tabId: string | undefined
  entries: readonly Entry[]
  live: boolean
}) {
  const { model, taskId, tabId, entries, live } = o
  const points = useMemo(() => forkPoints(tabId ? entries : [], live), [tabId, entries, live])
  const fork = useCallback(
    async (entry: Entry, message: string) => {
      if (!tabId) return
      const own = entry.role === "user"
      const which = [taskId, tabId, message, own].join(" ")
      if (making.has(which)) return
      making.add(which)
      toast(t("rewind.forking"))
      try {
        /* act-ok: 3 fork toast shows making */
        const reply = await model.client.request<ForkReply>("chat.fork", {
          taskId,
          tabId,
          message,
          ...(own ? {} : { through: true }),
        })
        if (own) backInComposer(model, reply.taskId, reply.tabId, [], entry)
        openOnChat(reply.taskId)
        pickNarrowView(reply.taskId, reply.tabId, "chat")
        model.selectWhenListed(reply.taskId)
        if (reply.started) toast(forkNote(reply))
        else toast(t("rewind.forkNotStarted", { reason: reply.reason ?? "" }), "error")
      } catch (err) {
        toast(forkError(err), "error")
      } finally {
        making.delete(which)
      }
    },
    [model, taskId, tabId],
  )
  return { fork: tabId ? fork : undefined, points }
}
