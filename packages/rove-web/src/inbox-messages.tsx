/**
 * A notify row of the External messages workspace, opened: what an outside agent sent through the Relay Inbox
 * (`rove inbox`), read-only. The row is a session with no engine; "give to an agent" starts one in it on this text.
 */

import { type ReactNode, useEffect, useState } from "react"
import { errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import { MarkdownView } from "./markdown-view.tsx"
import type { AppModel } from "./model.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import * as s from "./ui/transcript.ts"

interface Message {
  readonly from: string
  readonly at: string
  readonly text: string
}

/** `fallback`: what the workspace shows for an emptied session, for a row whose text is gone. */
export function ExternalMessage({ model, taskId, fallback }: { model: AppModel; taskId: string; fallback: ReactNode }) {
  const [message, setMessage] = useState<Message | "none" | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setMessage(null)
    model.client.request<Message>("inbox.message", { id: taskId }).then(setMessage, () => setMessage("none"))
  }, [model, taskId])
  if (message === null) return null
  if (message === "none") return fallback

  const toAgent = () => {
    setBusy(true)
    // The engine tab the daemon opens replaces this view.
    model.client.request("inbox.toAgent", { id: taskId }).catch((err: unknown) => {
      setBusy(false)
      toast(errorText(err), "error")
    })
  }
  return (
    <div className={s.CHAT}>
      <div className={s.CHAT_THREAD}>
        <article className={s.chatEntryClass({ flash: false, current: false })}>
          <header className={s.CHAT_HEAD}>
            <span className={s.chatWho("user")}>{message.from}</span>
            <span className={s.CHAT_WHEN}>{new Date(message.at).toLocaleString()}</span>
            <Button className="ml-auto" disabled={busy} onClick={toAgent}>
              {t("workspace.external.toAgent")}
            </Button>
          </header>
          <MarkdownView source={message.text} />
        </article>
      </div>
    </div>
  )
}
