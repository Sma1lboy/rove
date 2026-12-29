import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { dropDraft, useFormDraft } from "../terminal/composer/form-draft.ts"
import { composing } from "../terminal/composer/ime.ts"
import { deliver } from "../transcript/outbox.tsx"
import { toast } from "../ui.ts"
import {
  BOT_ASK,
  BOT_ASK_CHOICES,
  BOT_ASK_CONTEXT,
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
} from "../ui/chat/bot.ts"
import { ToolbarSearch } from "../ui/controls/toolbar-search.tsx"
import { botTab } from "./bots.ts"

const NO_EDIT = { draft: null as string | null, base: "", conflict: null as string | null }

interface FileTarget {
  model: AppModel
  taskId: string
  tabId?: string
  name: string
  busy: boolean
}

export function askBotFile({ model, taskId, name, tabId = botTab([]), busy }: FileTarget, what: string) {
  return deliver(model, taskId, tabId, t("bots.fileAskPrompt", { name, what }), busy)
}

export function BotFile(props: FileTarget & { text: string }) {
  const { model, taskId, name } = props
  const editKey = `form/bot-file/${taskId}/${name}`
  const askKey = `form/bot-file-ask/${taskId}/${name}`
  const [saved, setSaved] = useState<string | null>(null)
  const edited = useFormDraft(editKey, NO_EDIT)
  const { base, conflict } = edited.now
  const unsaved = edited.now.draft !== null && (edited.now.draft !== base || conflict !== null)
  const [open, setOpen] = useState<"edit" | "ask" | null>(unsaved ? "edit" : null)
  const draft = open === "edit" ? edited.now.draft : null
  const setDraft = (text: string) => edited.patch({ draft: text })
  const asked = useFormDraft(askKey, { ask: "" })
  const ask = open === "ask" ? asked.now.ask : null
  const setAsk = (text: string) => asked.patch({ ask: text })
  const leave = () => {
    if (!unsaved) edited.clear()
    setOpen(null)
  }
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
    asked.clear()
    setOpen(null)
    void askBotFile(props, what).catch(() => {})
  }
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const editing = draft !== null
  useEffect(() => {
    const el = field.current
    if (!editing || !el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editing])
  const text = saved ?? props.text
  const during = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error")
    } finally {
      setBusy(false)
    }
  }
  const edit = () =>
    during(async () => {
      if (unsaved) return setOpen("edit")
      const fresh = await model.client.request<{ files: Record<string, string> }>("bots.files", { taskId })
      setSaved(fresh.files[name] ?? "")
      edited.patch({ draft: fresh.files[name] ?? "", base: fresh.files[name] ?? "" })
      setOpen("edit")
    })
  const latest = conflict ?? base
  const added = conflict?.startsWith(base) ? conflict.slice(base.length) : ""
  const addAdded = () => {
    if (draft === null || conflict === null) return
    edited.patch({
      draft: draft + (draft.endsWith("\n") || added.startsWith("\n") ? "" : "\n") + added,
      base: conflict,
      conflict: null,
    })
  }
  const save = () =>
    during(async () => {
      if (draft === null || busy || draft === latest) return
      /* act-ok: 3 save button has busy */
      const result = await model.client.request<{ conflict?: string }>("bots.fileSave", {
        taskId,
        file: name,
        text: draft,
        expected: latest,
      })
      if (result.conflict !== undefined) {
        setSaved(result.conflict)
        edited.patch({ conflict: result.conflict })
        return
      }
      setSaved(draft)
      edited.clear()
      setOpen(null)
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
              onClick={() => setOpen("ask")}
            >
              <Icon name="sparkles" />
            </Button>
            <Button
              variant="icon"
              aria-label={t("bots.fileEdit", { name })}
              title={t("bots.fileEdit", { name })}
              busy={busy}
              onClick={() => void edit()}
            >
              <Icon name="edit" />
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
              if (composing(e)) return
              if (e.key === "Escape") leave()
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
          />
          <div className={BOT_FILE_ACTIONS}>
            <Button
              onClick={() => {
                setOpen(null)
                dropDraft(askKey, () => setOpen("ask"))
              }}
            >
              {t("dialog.cancel")}
            </Button>
            <Button tone="primary" disabled={ask.trim() === ""} onClick={send}>
              {t("bots.fileAskSend")}
            </Button>
          </div>
        </>
      ) : draft === null ? (
        <FilePreview name={name} text={text.trim()} />
      ) : (
        <>
          <textarea
            className={BOT_FILE_EDIT}
            aria-label={name}
            value={draft}
            disabled={busy}
            ref={field}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (composing(e)) return
              if (e.key === "Escape") leave()
              if (conflict === null && e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save()
            }}
          />
          <Fold open={conflict !== null}>
            {conflict !== null &&
              (added.trim() ? (
                <div className={BOT_ASK}>
                  <p role="alert" className={BOT_ASK_CONTEXT}>
                    {t("bots.fileAdded")}
                  </p>
                  <span className={BOT_FILE_BODY}>{added.trim()}</span>
                  <div className={BOT_ASK_CHOICES}>
                    <Button tone="primary" disabled={busy} onClick={addAdded}>
                      {t("bots.fileAddAdded")}
                    </Button>
                  </div>
                </div>
              ) : (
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
              ))}
          </Fold>
          <div className={BOT_FILE_ACTIONS}>
            <Button
              disabled={busy}
              onClick={() => {
                setOpen(null)
                if (unsaved) dropDraft(editKey, () => setOpen("edit"))
                else edited.clear()
              }}
            >
              {t("dialog.cancel")}
            </Button>
            <Button tone="primary" busy={busy} disabled={draft === latest} onClick={() => void save()}>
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
  const [query, setQuery] = useState("")
  const term = query.trim().toLowerCase()
  const matches = term
    ? text
        .split("\n")
        .filter((line) => line.toLowerCase().includes(term))
        .join("\n")
    : text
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
      {open && name === "MEMORY.md" && (
        <ToolbarSearch label={t("bots.filterMemory")} value={query} onChange={setQuery} />
      )}
      <Swap on={open}>
        <span ref={body} className={`${BOT_FILE_BODY} ${open ? "block max-h-72 overflow-auto" : "line-clamp-3"}`}>
          {matches || t(term ? "bots.noMemoryMatch" : "bots.fileEmpty")}
        </span>
      </Swap>
      {(open || clipped) && (
        <Button
          variant="row"
          className={BOT_FOLD_TOGGLE}
          aria-expanded={open}
          onClick={() => {
            setQuery("")
            setOpen(!open)
          }}
        >
          <span className={BOT_LINE_LEAD}>
            <Chevron right={!open} />
          </span>
          {t(open ? "rail.collapseGroup" : "rail.expandGroup", { name })}
        </Button>
      )}
    </>
  )
}
