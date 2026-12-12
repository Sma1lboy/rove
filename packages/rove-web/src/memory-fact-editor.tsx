import { IconPencil, IconTrash } from "@tabler/icons-react"
import { useMemo, useRef, useState } from "react"
import type { BridgeClient } from "./bridge.ts"
import { errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import { type Fact, memoryFacts } from "./memory-facts.ts"
import { toast } from "./ui.ts"
import { BOT_FILE_ACTIONS, BOT_FILE_ASK } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { diffCodeClass } from "./ui/diff-row.ts"
import { FIELD, FIELD_LABEL } from "./ui/form.ts"
import { Swap } from "./ui/motion.tsx"
import { rowClass } from "./ui/row.ts"

const reveal = (element: HTMLDivElement | null) => element?.scrollIntoView({ block: "nearest" })

export function MemoryFactEditor(props: {
  client: BridgeClient
  taskId: string
  snapshot: string
  onSaved: (text: string) => void
  onClose: () => void
  onEditFile: () => void
}) {
  const [base, setBase] = useState(props.snapshot)
  const facts = useMemo(() => memoryFacts(base), [base])
  const [selected, select] = useState<Fact | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState("")
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const text = selected && facts.change(selected, draft)
  const confirm = async () => {
    if (pending.current || text === null) return
    pending.current = true
    setBusy(true)
    try {
      const result = await props.client.request<{ conflict?: string }>("bots.fileSave", {
        taskId: props.taskId,
        file: "MEMORY.md",
        expected: base,
        text,
      })
      if (result.conflict === undefined) {
        props.onSaved(text)
        props.onClose()
        toast(t(draft === null ? "bots.factForgotten" : "bots.factChanged"))
        return
      }
      props.onSaved(result.conflict)
      setBase(result.conflict)
      select(null)
      setError(t("bots.factConflict"))
    } catch (err) {
      setError(errorText(err))
    }
    pending.current = false
    setBusy(false)
  }
  const choose = (fact: Fact | null, value: string | null) => {
    select(fact)
    setDraft(value)
    setError("")
  }
  return (
    <div
      key={selected?.start ?? "list"}
      ref={reveal}
      className="flex min-w-0 flex-col gap-2 motion-safe:animate-fade-in"
    >
      {error && (
        <p className="m-0 text-meta text-error" role="alert">
          {error}
        </p>
      )}
      {selected ? (
        <>
          <Swap on={selected.start} className="flex flex-col gap-1 font-mono text-meta">
            <span className={diffCodeClass("del")}>− {selected.body}</span>
            {draft !== null && draft.trim() !== selected.body && (
              <span className={diffCodeClass("add")}>+ {draft.trim()}</span>
            )}
          </Swap>
          {draft === null ? (
            <p className={FIELD_LABEL}>{t("bots.factRemove")}</p>
          ) : (
            <label className={FIELD}>
              <span className={FIELD_LABEL}>{t("bots.factNew")}</span>
              <textarea
                className={BOT_FILE_ASK}
                disabled={busy}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            </label>
          )}
          {draft !== null && draft !== selected.body && text === null && (
            <p className={FIELD_LABEL}>{t("bots.factInvalid")}</p>
          )}
          <div className={BOT_FILE_ACTIONS}>
            <Button disabled={busy} onClick={() => choose(null, null)}>
              {t("dialog.cancel")}
            </Button>
            <Button variant={draft === null ? "danger" : "filled"} disabled={busy || text === null} onClick={confirm}>
              {t(draft === null ? "bots.factForget" : "bots.factSave")}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className={FIELD_LABEL}>{t(facts.unique.length ? "bots.factHint" : "bots.factEmpty")}</p>
          <div className="max-h-72 overflow-auto">
            {facts.unique.map((fact) => (
              <div key={fact.start} className="flex items-stretch gap-1">
                <Button
                  variant="row"
                  className={`min-w-0 ${rowClass({ size: "file" })}`}
                  onClick={() => choose(fact, fact.body)}
                >
                  <span className="min-w-0 flex-1 wrap-anywhere">{fact.body}</span>
                  <IconPencil className="size-3.5 flex-none" aria-hidden="true" />
                </Button>
                <Button
                  variant="icon"
                  className="h-auto touch:h-auto"
                  title={t("bots.factForgetAction")}
                  aria-label={t("bots.factForgetWhich", { fact: fact.body })}
                  onClick={() => choose(fact, null)}
                >
                  <IconTrash aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
          <div className={BOT_FILE_ACTIONS}>
            <Button onClick={props.onEditFile}>{t("bots.factWhole")}</Button>
            <Button onClick={props.onClose}>{t("dialog.cancel")}</Button>
          </div>
        </>
      )}
    </div>
  )
}
