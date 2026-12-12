import { IconBookmarkPlus } from "@tabler/icons-react"
import { useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import type { BridgeClient } from "./bridge.ts"
import { DialogShell, errorText } from "./dialogs.tsx"
import { t, useLocale } from "./i18n/index.ts"
import { closeDialog, dialog, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { FIELD, FIELD_LABEL, TEXTAREA } from "./ui/form.ts"
import { DIALOG_BODY } from "./ui/overlay.ts"
import { ACTIONS, INPUT } from "./ui/text.ts"

const LIMIT = 280
const file = "MEMORY.md"
const oneLine = (text: string) =>
  text
    .trim()
    .replace(/^[-*+]\s+/, "")
    .replace(/\s+/g, " ")
    .trim()

export async function appendMemory(client: Pick<BridgeClient, "request">, taskId: string, fact: string) {
  const { files } = await client.request<{ files: Record<string, string> }>("bots.files", { taskId })
  const expected = files[file] ?? ""
  if (expected.split("\n").some((line) => oneLine(line) === fact)) return "duplicate"
  const separator = expected && !expected.endsWith("\n") ? "\n" : ""
  const text = `${expected}${separator}- ${fact}\n`
  const result = await client.request<{ conflict?: string }>("bots.fileSave", { taskId, file, text, expected })
  return result.conflict === undefined ? "saved" : "conflict"
}

type Target = { client: BridgeClient; bot: TaskRow }

function MemoryDialog({ client, bot, source }: Target & { source: string }) {
  useLocale()
  const [draft, setDraft] = useState(oneLine(source))
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const fact = oneLine(draft)
  const long = Array.from(fact).length > LIMIT
  const name = bot.label
  const close = () => {
    if (!pending.current) closeDialog()
  }
  const save = async () => {
    if (pending.current || !fact || long) return
    pending.current = true
    setBusy(true)
    setError("")
    const origin = dialog.get()
    try {
      const result = await appendMemory(client, bot.id, fact)
      if (result === "saved") {
        if (dialog.get() === origin) closeDialog()
        toast(t("transcript.memorySaved", { name }))
        return
      }
      setError(result === "duplicate" ? t("transcript.memoryDuplicate") : t("transcript.memoryChanged"))
    } catch (err) {
      setError(errorText(err))
    }
    pending.current = false
    setBusy(false)
  }
  return (
    <DialogShell title={t("transcript.memoryTitle", { name })} onClose={close}>
      <div className={DIALOG_BODY}>
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{t("transcript.memoryFact")}</span>
          <textarea
            className={`${INPUT} ${TEXTAREA}`}
            rows={4}
            disabled={busy}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value)
              setError("")
            }}
          />
        </label>
        {(long || error) && (
          <p role="alert" className="text-meta text-error motion-safe:animate-fade-in">
            {long ? t("transcript.memoryLong", { limit: LIMIT }) : error}
          </p>
        )}
        <div className={ACTIONS}>
          <Button variant="link" disabled={busy} onClick={close}>
            {t("dialog.cancel")}
          </Button>
          <Button variant="filled" disabled={busy || !fact || long} onClick={save}>
            {t("transcript.memorySave")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

export function RememberMessage({ client, bot, source }: Target & { source: () => string }) {
  const label = t("transcript.remember")
  return (
    <Button
      variant="icon"
      aria-label={label}
      title={label}
      data-tp-part="entry-remember"
      onClick={() => dialog.set(<MemoryDialog client={client} bot={bot} source={source()} />)}
    >
      <IconBookmarkPlus aria-hidden="true" />
    </Button>
  )
}
