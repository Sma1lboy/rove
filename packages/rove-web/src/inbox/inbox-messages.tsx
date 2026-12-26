import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { type ReactNode, useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import { dayClock, needsYear } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { MarkdownView } from "../transcript/markdown-view.tsx"
import { ImageRef } from "../transcript/transcript-image.tsx"
import { toast } from "../ui.ts"
import * as s from "../ui/chat/transcript.ts"
import { ChannelMark } from "./channel-mark.tsx"

interface Message {
  readonly from: string
  readonly icon?: string
  readonly at: string
  readonly text: string
  readonly images?: readonly string[]
  readonly now?: { readonly name: string; readonly icon?: string }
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
  const channels = useStore(model.inboxChannels)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the row's title changes when a message joins it
  useEffect(() => {
    model.client.request<Thread>("inbox.message", { id: taskId }).then(
      (reply) => setThread({ id: taskId, messages: [...(reply.messages ?? [reply])].reverse() }),
      () => setThread("none"),
    )
  }, [model, taskId, stamp, channels])
  if (thread === "none") return fallback
  if (thread === null || thread.id !== taskId) return null

  const toAgent = () => {
    setBusy(true)
    model.client.request("inbox.toAgent", { id: taskId }).catch((err: unknown) => {
      setBusy(false)
      toast(errorText(err), "error")
    })
  }
  const head = thread.messages[0]
  return (
    <div className={s.CHAT}>
      <div className={s.CHAT_THREAD_WIDE}>
        <header className="flex items-center gap-2 font-sans text-title">
          <ChannelMark model={model} icon={head?.now ? head.now.icon : head?.icon} size="md" />
          <span className={s.chatWho("user")}>{head?.now?.name ?? head?.from}</span>
          <Button className="ml-auto" disabled={busy} onClick={toAgent}>
            {t("workspace.external.toAgent")}
          </Button>
        </header>
        {thread.messages.map((message) => (
          <article key={message.at} className="mt-5 text-display">
            <time className="mb-1 block font-sans text-meta text-subtle">
              {dayClock(message.at, needsYear(message.at))}
            </time>
            <MarkdownView source={message.text} />
            {message.images && (
              <div className={s.CHAT_IMAGES}>
                {message.images.map((path) => (
                  <ImageRef key={path} model={model} path={path} large />
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  )
}
