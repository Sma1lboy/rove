import { en as commonEn, zh as commonZh } from "@sma1lboy/rove-core/i18n/messages/common.ts"
import { DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useEffect, useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { useLocale } from "../i18n/index.ts"
import { dialog } from "../ui.ts"
import { DialogActions, DialogShell, useSubmit } from "../ui/controls/dialogs.tsx"

export interface PromptPush {
  readonly promptId: string
  readonly title: string
  readonly placeholder?: string
  readonly initial?: string
}

export function isPromptPush(data: unknown): data is PromptPush {
  const p = data as Partial<PromptPush> | null
  return !!p && typeof p.promptId === "string" && typeof p.title === "string"
}

function PromptDialog({ client, prompt }: { client: BridgeClient; prompt: PromptPush }) {
  const copy = (useLocale() === "zh" ? commonZh : commonEn).prompt
  const [value, setValue] = useState(prompt.initial ?? "")
  const answered = useRef(false)
  const { busy, error, submit } = useSubmit()
  useEffect(
    () => () => {
      if (!answered.current) void client.request("ui.promptReply", { promptId: prompt.promptId }).catch(() => {})
    },
    [client, prompt.promptId],
  )
  return (
    <DialogShell title={prompt.title}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          void submit(async () => {
            await client.request("ui.promptReply", { promptId: prompt.promptId, value })
            answered.current = true
          })
        }}
      >
        <input
          className={INPUT}
          aria-label={copy.fieldLabel}
          // biome-ignore lint/a11y/noAutofocus: a dialog's only field
          autoFocus
          spellCheck={false}
          value={value}
          placeholder={prompt.placeholder}
          onChange={(e) => setValue(e.target.value)}
        />
        <ErrorLine>{error}</ErrorLine>
        <DialogActions busy={busy} submitLabel={copy.submitLabel} />
      </form>
    </DialogShell>
  )
}

export function openPrompt(client: BridgeClient, prompt: PromptPush): void {
  if (dialog.get()) return
  dialog.set(<PromptDialog key={prompt.promptId} client={client} prompt={prompt} />)
}
