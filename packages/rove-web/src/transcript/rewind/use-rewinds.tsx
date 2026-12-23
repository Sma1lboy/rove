import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { type ReactNode, useCallback, useMemo, useState } from "react"
import type { RewindRow } from "rove-bridge/protocol"
import { t, useLocale } from "../../i18n/index.ts"
import { clock } from "../../lib/when.ts"
import type { AppModel } from "../../model.ts"
import { useSelector } from "../../store.ts"
import { dialog, toast } from "../../ui.ts"
import { CHAT_COMPACTION_TEXT, CHAT_COMPACTION_WHEN, chatCompactionClass } from "../../ui/chat/transcript.ts"
import { quoteOf } from "../attachments.tsx"
import type { Entry } from "../transcript-data.ts"
import { type RewindReply, rewindError, withAside } from "./rewind-data.ts"
import { RewindDialog } from "./rewind-dialog.tsx"
import { backInComposer } from "./set-aside.ts"

export const BEFORE_ALL = -1
const NONE: readonly RewindRow[] = []

function RewoundRow(props: { model: AppModel; taskId: string; tabId: string; row: RewindRow; onDone: () => void }) {
  useLocale()
  const { model, taskId, tabId, row } = props
  const [busy, setBusy] = useState(false)
  const flip = async () => {
    setBusy(true)
    try {
      const reply = await model.client.request<RewindReply>("chat.rewind", { taskId, tabId, undo: row.id })
      backInComposer(model, taskId, tabId, reply.queued)
      const edited = reply.files.filter((file) => file.reverts && (file.owner === "hand" || file.owner === "mixed"))
      const done = t(row.undone ? "rewind.redone" : "rewind.undone")
      const text = edited.length > 0 ? `${done} ${t("rewind.flippedEdits", { count: edited.length })}` : done
      toast(withAside(text, reply))
      props.onDone()
    } catch (err) {
      toast(rewindError(err), "error")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={`${chatCompactionClass({ flash: false })} motion-safe:animate-fade-in`} data-tp-part="rewound">
      <span className={CHAT_COMPACTION_TEXT} title={quoteOf(row)}>
        {t(row.undone ? "rewind.rowUndone" : "rewind.row", { text: quoteOf(row) })}
      </span>
      <span className={CHAT_COMPACTION_WHEN}>· {clock(row.at)}</span>
      <Button size="sm" className="flex-none" disabled={busy} aria-busy={busy || undefined} onClick={() => void flip()}>
        {t(row.undone ? "rewind.redo" : "rewind.undo")}
      </Button>
    </div>
  )
}

export function useRewinds(o: {
  model: AppModel
  taskId: string
  tabId: string | undefined
  entries: readonly Entry[]
  refresh: () => Promise<void>
}): { rewind: ((entry: Entry) => void) | undefined; rows: ReadonlyMap<number, ReactNode> } {
  const { model, taskId, tabId, entries, refresh } = o
  const row = useSelector(model.tabs, (tabs) => (tabId ? tabs[taskId]?.find((tab) => tab.id === tabId) : undefined))
  const own = row?.kind === "engine" && !row.viewOf ? tabId : undefined
  const rewinds = (own && row?.rewinds) || NONE
  const done = useCallback(() => void refresh(), [refresh])
  const rewind = useCallback(
    (entry: Entry) => {
      if (own) dialog.set(<RewindDialog model={model} taskId={taskId} tabId={own} entry={entry} onDone={done} />)
    },
    [model, taskId, own, done],
  )
  const rows = useMemo(() => {
    const at = new Map<number, ReactNode>()
    const latest = [...entries].reverse()
    for (const made of own ? rewinds : NONE) {
      const after = latest.find((entry) => Date.parse(entry.at) <= made.at)?.index ?? BEFORE_ALL
      at.set(
        after,
        <>
          {at.get(after)}
          <RewoundRow key={made.id} model={model} taskId={taskId} tabId={own as string} row={made} onDone={done} />
        </>,
      )
    }
    return at
  }, [rewinds, entries, model, taskId, own, done])
  return { rewind: own ? rewind : undefined, rows }
}
