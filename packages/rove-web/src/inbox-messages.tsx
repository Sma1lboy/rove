import { type ReactNode, useEffect, useState } from "react"
import { errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import { MarkdownView } from "./markdown-view.tsx"
import type { AppModel } from "./model.ts"
import { ImageThumb } from "./transcript-view.tsx"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import * as s from "./ui/transcript.ts"

interface Message {
  readonly from: string
  readonly at: string
  readonly text: string
  readonly images?: readonly { readonly type: string; readonly data: string }[]
}

interface Thread extends Message {
  readonly messages?: readonly Message[]
}

export function ExternalMessage({
  model,
  taskId,
  stamp,
  fallback,
}: { model: AppModel; taskId: string; stamp: string; fallback: ReactNode }) {
  const [thread, setThread] = useState<{ id: string; messages: readonly Message[] } | "none" | null>(null)
  const [busy, setBusy] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the row's title changes when a message joins it
  useEffect(() => {
    model.client.request<Thread>("inbox.message", { id: taskId }).then(
      (reply) => setThread({ id: taskId, messages: [...(reply.messages ?? [reply])].reverse() }),
      () => setThread("none"),
    )
  }, [model, taskId, stamp])
  if (thread === "none") return fallback
  if (thread === null || thread.id !== taskId) return null

  const toAgent = () => {
    setBusy(true)
    model.client.request("inbox.toAgent", { id: taskId }).catch((err: unknown) => {
      setBusy(false)
      toast(errorText(err), "error")
    })
  }
  return (
    <div className={s.CHAT}>
      <div className={s.CHAT_THREAD_WIDE}>
        <header className="flex items-center gap-2 font-mono text-title">
          <span className={s.chatWho("user")}>{thread.messages[0]?.from}</span>
          <Button className="ml-auto" disabled={busy} onClick={toAgent}>
            {t("workspace.external.toAgent")}
          </Button>
        </header>
        {thread.messages.map((message) => (
          <article key={message.at} className="mt-5 text-display">
            <time className="mb-1 block font-mono text-meta text-subtle">{new Date(message.at).toLocaleString()}</time>
            <MarkdownView source={message.text} />
            {message.images && (
              <div className={s.CHAT_IMAGES}>
                {message.images.map((image, i) => (
                  <ImageThumb
                    // biome-ignore lint/suspicious/noArrayIndexKey: a stored message never changes
                    key={i}
                    large
                    url={`data:${image.type};base64,${image.data}`}
                    name={`${message.from} ${i + 1}`}
                  />
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  )
}
