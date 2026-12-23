import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { pageMenu } from "../browser/phone-browser-more.tsx"
import { SourceEditor } from "../editor/lazy-editor.ts"
import { type Passage, passageQuote, renderedPassage } from "../editor/passage.ts"
import { ConflictBar, SaveNote } from "../editor/save-bar.tsx"
import { useTextDoc } from "../editor/text-doc.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useKeptScroll } from "../lib/kept/scroll-hold.ts"
import { requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { MarkdownBody } from "../transcript/markdown/markdown-body.tsx"
import { passageHosts } from "../transcript/quote-selection.tsx"
import { openMenu } from "../ui.ts"
import { DOC_TEXT } from "../ui/controls/editor.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { PLACEHOLDER_LINE } from "../ui/controls/text.ts"
import { BROWSER, BROWSER_BAR, SIDE_EMPTY } from "../ui/shell/panel.ts"
import { addToMessage, docMenu } from "./doc-actions.tsx"
import { DocHistory } from "./doc-history.tsx"
import { docSource } from "./doc-source.ts"
import { docEditing, docScroll } from "./doc-views.ts"

const RENDERED_MAX_CHARS = 500_000

function Rendered({ text, docKey, onQuote }: { text: string; docKey: string; onQuote: (passage: Passage) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const quote = useRef(onQuote)
  quote.current = onQuote
  const onScroll = useKeptScroll(
    box,
    docKey,
    true,
    (key) => docScroll.get(key) ?? 0,
    (key, top) => docScroll.set(key, top),
  )
  useEffect(() => {
    const el = box.current
    if (!el) return
    passageHosts.set(el, {
      pick: (range, picked) => {
        const passage = renderedPassage(range, picked)
        return passage && (() => quote.current(passage))
      },
    })
    return () => void passageHosts.delete(el)
  }, [])
  return (
    <div ref={box} className={DOC_TEXT} onScroll={onScroll} data-quote-to={docKey} data-doc-text="">
      {text.trim() ? (
        <MarkdownBody source={text.replace(/^\uFEFF/, "")} lines />
      ) : (
        <p className={PLACEHOLDER_LINE}>{t("docs.blank")}</p>
      )}
    </div>
  )
}

export function DocView({
  model,
  task,
  name,
  shown,
}: { model: AppModel; task: TaskRow; name: string; shown: boolean }) {
  useLocale()
  const latest = useRef(task)
  latest.current = task
  // biome-ignore lint/correctness/useExhaustiveDependencies: a task row is replaced on every update, its id is what the document hangs on
  const source = useMemo(() => docSource(model, latest.current, name), [model, task.id, name])
  const { doc, state } = useTextDoc(source, shown)
  const [editing, setEditing] = useState(() => docEditing.get(source.key) === true)
  const [history, setHistory] = useState(false)
  const quote = useCallback(
    (passage: Passage) => {
      const text = passageQuote(source.path(), passage)
      if (text) void addToMessage(model, latest.current, text, false)
    },
    [model, source],
  )
  const relist = () => void requestRemembered(model, "doc.list", { taskId: task.id }).catch(() => {})
  const menu = () => docMenu(model, latest.current, { name, path: source.path() }, relist)
  const menuNow = useRef(menu)
  menuNow.current = menu
  const narrow = useNarrow()
  useEffect(() => {
    if (!narrow || !shown) return
    const items = () => menuNow.current()
    pageMenu.items = items
    return () => {
      if (pageMenu.items === items) pageMenu.items = null
    }
  }, [narrow, shown])
  const readOnly = state.disk?.readOnly
  const long = state.text.length > RENDERED_MAX_CHARS

  if (state.phase === "loading" || state.phase === "failed")
    return (
      <div className={BROWSER}>
        <SectionPending
          failed={state.phase === "failed"}
          error={state.error}
          rows={8}
          className="px-3"
          onRetry={() => void doc.refresh()}
        />
      </div>
    )
  if (state.phase === "gone") return <p className={SIDE_EMPTY}>{t("docs.gone")}</p>
  return (
    <div className={BROWSER} data-doc={name}>
      <div className={`${BROWSER_BAR} px-2`}>
        <Segmented
          label={t("docs.mode")}
          value={history ? "history" : !readOnly && (editing || long) ? "edit" : "read"}
          picks={[
            ...(long ? [] : [{ value: "read" as const, label: t("docs.read") }]),
            ...(readOnly ? [] : [{ value: "edit" as const, label: t("docs.edit") }]),
            { value: "history", label: t("docs.history") },
          ]}
          onPick={(mode) => {
            setHistory(mode === "history")
            if (mode === "history" || long || readOnly) return
            docEditing.set(source.key, mode === "edit")
            setEditing(mode === "edit")
          }}
        />
        <div className="flex min-w-0 flex-1">
          <SaveNote doc={doc} />
        </div>
        {!narrow && (
          <Button
            variant="icon"
            aria-label={t("docs.more")}
            title={t("docs.more")}
            onClick={(e) => openMenu(e, menu())}
          >
            <Icon name="more" />
          </Button>
        )}
      </div>
      <ConflictBar doc={doc} />
      {history ? (
        <DocHistory model={model} task={task} doc={doc} shown={shown} />
      ) : readOnly ? (
        <p className={SIDE_EMPTY}>{t(readOnly === "too-large" ? "docs.tooLarge" : "docs.notText")}</p>
      ) : editing || long ? (
        <SourceEditor doc={doc} label={name} quoteKey={source.key} onQuote={quote} />
      ) : (
        <Rendered text={state.text} docKey={source.key} onQuote={quote} />
      )}
    </div>
  )
}
