import { IconPencil, IconSparkles } from "@tabler/icons-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { botTab } from "./bots.ts"
import { useFileDraft } from "./file-drafts.ts"
import { t } from "./i18n/index.ts"
import { composing } from "./ime.ts"
import type { AppModel } from "./model.ts"
import { deliver } from "./outbox.tsx"
import { toast } from "./ui.ts"
import {
  BOT_EMPTY,
  BOT_FILE,
  BOT_FILE_ACTIONS,
  BOT_FILE_ASK,
  BOT_FILE_BODY,
  BOT_FILE_EDIT,
  BOT_FILE_NAME,
  BOT_FILE_TOP,
  BOT_FOLD_TOGGLE,
  BOT_LINE_LEAD,
} from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { Fold, Swap } from "./ui/motion.tsx"

export function BotFile(props: { model: AppModel; taskId: string; name: string; text: string; busy: boolean }) {
  const { model, taskId, name } = props
  const [saved, setSaved] = useState<string | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [base, setBase] = useState("")
  const [conflict, setConflict] = useState<string | null>(null)
  const [ask, setAsk] = useState<string | null>(null)
  useEffect(() => {
    if (props.busy) return
    model.client.request<{ files: Record<string, string> }>("bots.files", { taskId }).then(
      (fresh) => setSaved(fresh.files[name] ?? ""),
      () => {},
    )
  }, [props.busy, model, taskId, name])
  const send = (): void => {
    const what = ask?.trim()
    if (!what) return
    setAsk(null)
    void deliver(model, taskId, botTab([]), t("bots.fileAskPrompt", { name, what }), props.busy).catch(() => {})
  }
  const { slot, busy } = useFileDraft(model, taskId, name)
  const [restored, setRestored] = useState(slot.read)
  useLayoutEffect(() => {
    if (!restored) return
    setDraft(restored.draft)
    setBase(restored.base)
    setConflict(restored.conflict)
  }, [restored])
  useLayoutEffect(() => {
    if (draft !== null) slot.keep({ draft, base, conflict })
  }, [slot, draft, base, conflict])
  useLayoutEffect(
    () =>
      slot.onSaved((text) => {
        setSaved(text)
        setDraft(null)
        setRestored(null)
      }),
    [slot],
  )
  const discard = () => {
    slot.discard()
    setDraft(null)
    setRestored(null)
  }
  const field = useRef<HTMLTextAreaElement>(null)
  const editing = draft !== null
  useEffect(() => {
    const el = field.current
    if (!editing || !el) return
    if (restored) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editing, restored])
  const text = saved ?? props.text
  const during = async (work: () => Promise<void>) => {
    if (slot.busy.get()) return
    slot.busy.set(true)
    try {
      await work()
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error")
    } finally {
      slot.busy.set(false)
    }
  }
  const edit = () =>
    during(async () => {
      const fresh = await model.client.request<{ files: Record<string, string> }>("bots.files", { taskId })
      setSaved(fresh.files[name] ?? "")
      setBase(fresh.files[name] ?? "")
      setConflict(null)
      setDraft(fresh.files[name] ?? "")
    })
  const save = () =>
    during(async () => {
      if (draft === null || busy || draft === base) return
      const result = await model.client.request<{ conflict?: string }>("bots.fileSave", {
        taskId,
        file: name,
        text: draft,
        expected: base,
      })
      if (result.conflict !== undefined) {
        setBase(result.conflict)
        setSaved(result.conflict)
        setConflict(result.conflict)
        return
      }
      slot.saved(draft)
    })
  return (
    <div className={BOT_FILE} data-tp-part="bot-file">
      <div className={BOT_FILE_TOP}>
        <span className={BOT_FILE_NAME}>{name}</span>
        {draft === null && ask === null && (
          <span className="flex items-center gap-1">
            <Button
              variant="icon"
              aria-label={t("bots.fileAsk", { name })}
              title={t("bots.fileAsk", { name })}
              onClick={() => setAsk("")}
            >
              <IconSparkles aria-hidden="true" />
            </Button>
            <Button
              variant="icon"
              aria-label={t("bots.fileEdit", { name })}
              title={t("bots.fileEdit", { name })}
              disabled={busy}
              onClick={() => void edit()}
            >
              <IconPencil aria-hidden="true" />
            </Button>
          </span>
        )}
      </div>
      {ask !== null ? (
        <>
          <textarea
            className={BOT_FILE_ASK}
            aria-label={t("bots.fileAsk", { name })}
            placeholder={t(name === "SOUL.md" ? "bots.fileAskSoul" : "bots.fileAskMemory")}
            value={ask}
            // biome-ignore lint/a11y/noAutofocus: opened by the press that asked for this field
            autoFocus
            onChange={(e) => setAsk(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setAsk(null)
              if (e.key === "Enter" && !e.shiftKey && !composing(e)) {
                e.preventDefault()
                send()
              }
            }}
          />
          <div className={BOT_FILE_ACTIONS}>
            <Button onClick={() => setAsk(null)}>{t("dialog.cancel")}</Button>
            <Button variant="filled" disabled={ask.trim() === ""} onClick={send}>
              {t("bots.fileAskSend")}
            </Button>
          </div>
        </>
      ) : draft === null ? (
        <FilePreview name={name} text={text.trim()} />
      ) : (
        <>
          {restored && <output className={`${BOT_EMPTY} motion-safe:animate-fade-in`}>{t("bots.fileRestored")}</output>}
          <textarea
            className={BOT_FILE_EDIT}
            aria-label={name}
            value={draft}
            disabled={busy}
            ref={field}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !busy) discard()
              if (conflict === null && e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save()
            }}
          />
          <Fold open={conflict !== null}>
            {conflict !== null && (
              <>
                <p role="alert" className={BOT_EMPTY}>
                  {t("bots.fileConflict")}
                </p>
                <textarea
                  readOnly
                  className={`w-full ${BOT_FILE_ASK}`}
                  aria-label={t("bots.fileLatest")}
                  value={conflict}
                />
              </>
            )}
          </Fold>
          <div className={BOT_FILE_ACTIONS}>
            <Button disabled={busy} onClick={discard}>
              {t("dialog.cancel")}
            </Button>
            <Button variant="filled" disabled={busy || draft === base} onClick={() => void save()}>
              {conflict === null ? t("dialog.save") : t("bots.fileReplace")}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

function FilePreview({ name, text }: { name: string; text: string }) {
  const [open, setOpen] = useState(false)
  const [clipped, setClipped] = useState(false)
  const body = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = body.current
    if (!el || open) return
    const measure = () => setClipped(text.length > 0 && el.scrollHeight > el.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [open, text])
  return (
    <>
      <Swap on={open}>
        <span ref={body} className={`${BOT_FILE_BODY} ${open ? "block max-h-72 overflow-auto" : "line-clamp-3"}`}>
          {text || t("bots.fileEmpty")}
        </span>
      </Swap>
      {(open || clipped) && (
        <Button variant="row" className={BOT_FOLD_TOGGLE} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className={BOT_LINE_LEAD}>
            <Chevron right={!open} />
          </span>
          {t(open ? "rail.collapseGroup" : "rail.expandGroup", { name })}
        </Button>
      )}
    </>
  )
}
