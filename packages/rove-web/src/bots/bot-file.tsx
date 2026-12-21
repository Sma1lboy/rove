import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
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

type Draft = { draft: string; base: string; conflict: string | null }
const drafts = new WeakMap<AppModel, Map<string, Draft>>()
const draftsOf = (model: AppModel): Map<string, Draft> => {
  const files = drafts.get(model) ?? new Map<string, Draft>()
  drafts.set(model, files)
  return files
}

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
  const key = `${taskId}/${name}`
  const [saved, setSaved] = useState<string | null>(null)
  const [draft, setDraft] = useState<string | null>(() => draftsOf(model).get(key)?.draft ?? null)
  const [base, setBase] = useState(() => draftsOf(model).get(key)?.base ?? "")
  const [conflict, setConflict] = useState<string | null>(() => draftsOf(model).get(key)?.conflict ?? null)
  useEffect(() => {
    const files = draftsOf(model)
    if (draft === null || (draft === base && conflict === null)) files.delete(key)
    else files.set(key, { draft, base, conflict })
  }, [model, key, draft, base, conflict])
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
      const fresh = await model.client.request<{ files: Record<string, string> }>("bots.files", { taskId })
      setSaved(fresh.files[name] ?? "")
      setBase(fresh.files[name] ?? "")
      setConflict(null)
      setDraft(fresh.files[name] ?? "")
    })
  const latest = conflict ?? base
  const added = conflict?.startsWith(base) ? conflict.slice(base.length) : ""
  const addAdded = () => {
    if (draft === null || conflict === null) return
    setDraft(draft + (draft.endsWith("\n") || added.startsWith("\n") ? "" : "\n") + added)
    setBase(conflict)
    setConflict(null)
  }
  const save = () =>
    during(async () => {
      if (draft === null || busy || draft === latest) return
      const result = await model.client.request<{ conflict?: string }>("bots.fileSave", {
        taskId,
        file: name,
        text: draft,
        expected: latest,
      })
      if (result.conflict !== undefined) {
        setSaved(result.conflict)
        setConflict(result.conflict)
        return
      }
      draftsOf(model).delete(key)
      setSaved(draft)
      setDraft(null)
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
              <Icon name="sparkles" />
            </Button>
            <Button
              variant="icon"
              aria-label={t("bots.fileEdit", { name })}
              title={t("bots.fileEdit", { name })}
              disabled={busy}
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
              if (e.key === "Escape") setAsk(null)
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
          />
          <div className={BOT_FILE_ACTIONS}>
            <Button onClick={() => setAsk(null)}>{t("dialog.cancel")}</Button>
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
              if (e.key === "Escape") setDraft(null)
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
            <Button disabled={busy} onClick={() => setDraft(null)}>
              {t("dialog.cancel")}
            </Button>
            <Button tone="primary" disabled={busy || draft === latest} onClick={() => void save()}>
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
