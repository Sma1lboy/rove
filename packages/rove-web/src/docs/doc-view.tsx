import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { resolveTaskTabId } from "../browser/browser-deliver.ts"
import { type FileJump, jumpWaits, takeJump } from "../browser/file-jump.ts"
import { pageMenu } from "../browser/phone-browser-more.tsx"
import { EditorTools, type SourceTools } from "../editor/editor-tools.tsx"
import { RichEditor, SourceEditor } from "../editor/lazy-editor.ts"
import { mixedLineEndings } from "../editor/mixed-endings.ts"
import { type Passage, passageQuote, renderedPassage } from "../editor/passage.ts"
import { ConflictBar } from "../editor/save-bar.tsx"
import { useTextDoc } from "../editor/text-doc.ts"
import { t, useLocale } from "../i18n/index.ts"
import { requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useNarrow } from "../shell/layout.ts"
import { LongMarkdown, useLongScroll } from "../transcript/markdown/long-markdown.tsx"
import { OnPaper } from "../transcript/markdown/markdown-body.tsx"
import { passageHosts } from "../transcript/quote-selection.tsx"
import { type MenuItem, toast } from "../ui.ts"
import { DocTop } from "../ui/controls/doc-bar.tsx"
import { DOC_PAPER } from "../ui/controls/doc-paper.ts"
import { DOC_TEXT, DOC_TOOLS } from "../ui/controls/editor.ts"
import { RICH } from "../ui/controls/rich-text.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { PLACEHOLDER_LINE } from "../ui/controls/text.ts"
import { SIDE_EMPTY } from "../ui/shell/panel.ts"
import { addToMessage, docMenu, findRenamed, followRename, shareSaved } from "./doc-actions.tsx"
import { DocBelow, DocLead, type DocMode, DocTrail, DocWindow, SaveAlert } from "./doc-head.tsx"
import { DocHistory, GoneDoc } from "./doc-history.tsx"
import { DocLinks } from "./doc-links.tsx"
import { docSource } from "./doc-source.ts"
import { docEditing, docMarkdown, docScroll } from "./doc-views.ts"
import { FollowersButton, followDoc, followersItem, useDocSessions } from "./notes/doc-followers.tsx"
import { rangeOf, useMarks } from "./notes/doc-marks.ts"
import { DocNotesBar } from "./notes/doc-notes-bar.tsx"
import { type NotePlace, placeOf } from "./notes/doc-notes.ts"
import { useDocNotes } from "./notes/use-doc-notes.ts"

const RENDERED_MAX_CHARS = 500_000

function Rendered(props: {
  text: string
  docKey: string
  onQuote: (passage: Passage) => void
  onNote: (passage: Passage) => void
  marks: readonly NotePlace[]
  goTo: NotePlace | null
}) {
  const { text, docKey, onQuote, onNote, marks, goTo } = props
  const box = useRef<HTMLDivElement>(null)
  const quote = useRef(onQuote)
  quote.current = onQuote
  const note = useRef(onNote)
  note.current = onNote
  useMarks(box, marks)
  useEffect(() => {
    const range = goTo && box.current && rangeOf(box.current, goTo)
    range?.startContainer.parentElement?.scrollIntoView({ block: "center" })
  }, [goTo])
  const { onScroll, onReady } = useLongScroll(
    box,
    docKey,
    true,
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
      note: (range, picked) => {
        const passage = renderedPassage(range, picked)
        return passage && (() => note.current(passage))
      },
    })
    return () => void passageHosts.delete(el)
  }, [])
  return (
    <div ref={box} className={DOC_TEXT} onScroll={onScroll} data-quote-to={docKey} data-doc-text="">
      {text.trim() ? (
        <OnPaper.Provider value>
          <LongMarkdown
            source={text.replace(/^\uFEFF/, "")}
            placeKey={docKey}
            scrolled={(docScroll.get(docKey) ?? 0) > 0}
            aim={goTo?.from}
            onReady={onReady}
          />
        </OnPaper.Provider>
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
  jump,
}: { model: AppModel; task: TaskRow; name: string; shown: boolean; jump?: FileJump }) {
  useLocale()
  const latest = useRef(task)
  latest.current = task
  // biome-ignore lint/correctness/useExhaustiveDependencies: a task row is replaced on every update, its id is what the document hangs on
  const source = useMemo(() => docSource(model, latest.current, name), [model, task.id, name])
  const { doc, state } = useTextDoc(source, shown)
  const [editing, setEditing] = useState(() => docEditing.get(source.key) === true)
  const [history, setHistory] = useState(false)
  const [tools, setTools] = useState<SourceTools | null>(null)
  const { sessions, reload } = useDocSessions(model, task.id, name, shown)
  const [markdown, setMarkdown] = useState(() => docMarkdown.get("on") === true)
  const quote = useCallback(
    (passage: Passage) => {
      const text = passageQuote(source.path(), passage)
      const taskId = latest.current.id
      const tab = model.tabs.get()[taskId]?.find((row) => row.id === resolveTaskTabId(model, taskId))
      if (!text) return
      void addToMessage(model, latest.current, text, false).then((added) => {
        if (added && tab?.kind === "engine")
          return followDoc(model, { taskId, tabId: tab.id }, name, { why: "quoted" }).then(reload, () => {})
      })
    },
    [model, source, name, reload],
  )
  const root = useRef<HTMLDivElement>(null)
  const { marks, goTo, show, annotate } = useDocNotes(doc, root)
  const ready = state.phase === "ready"
  useEffect(() => {
    if (!ready || !jumpWaits(jump)) return
    takeJump(jump)
    setHistory(false)
    const { text } = doc.state.get()
    const line = text.split("\n", jump.line).join("\n").trimEnd().split("\n").length
    show(placeOf(text, { from: line, to: line, text: "" }))
  }, [ready, jump, doc, show])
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
  const gone = state.phase === "gone" && shown
  useEffect(() => {
    if (!gone) return
    let left = false
    void findRenamed(model, latest.current, name).then(
      (to) => to && !left && followRename(latest.current, name, to),
      () => {},
    )
    return () => {
      left = true
    }
  }, [gone, model, name])
  const readOnly = state.disk?.readOnly
  // biome-ignore lint/correctness/useExhaustiveDependencies: typing must not swap the editor under the cursor
  const { long, mixed } = useMemo(
    () => ({ long: state.text.length > RENDERED_MAX_CHARS, mixed: mixedLineEndings(state.text) }),
    [doc, state.phase, state.outside, editing, history, markdown],
  )
  const formattable = editing && !long && !mixed && !history && !readOnly

  if (state.phase === "loading" || state.phase === "failed")
    return (
      <div className={DOC_PAPER}>
        <DocBelow trail={<DocWindow taskId={task.id} />}>
          <SectionPending
            failed={state.phase === "failed"}
            error={state.error}
            rows={8}
            className="px-3"
            onRetry={() => void doc.refresh()}
          />
        </DocBelow>
      </div>
    )
  const notesBar = (
    <DocNotesBar
      model={model}
      task={task}
      docKey={source.key}
      name={name}
      sessions={sessions}
      path={() => source.path()}
      text={() => doc.state.get().text}
      onShow={(place) => {
        setHistory(false)
        show(place)
      }}
    />
  )
  if (state.phase === "gone")
    return (
      <div className={DOC_PAPER}>
        <DocBelow trail={<DocWindow taskId={task.id} />}>
          <GoneDoc model={model} task={task} name={name} onRestored={() => void doc.refresh()} />
        </DocBelow>
        {notesBar}
      </div>
    )
  const mode: DocMode = history ? "history" : !readOnly && (editing || long) ? "edit" : "read"
  const pickMode = (to: DocMode) => {
    setHistory(to === "history")
    show(null)
    if (to === "history" || long || readOnly) return
    docEditing.set(source.key, to === "edit")
    setEditing(to === "edit")
  }
  const following = { model, taskId: task.id, name, sessions }
  const lead = (tools: () => MenuItem[]) => (
    <DocLead
      mode={mode}
      picks={[...(long ? [] : ["read" as const]), ...(readOnly ? [] : ["edit" as const]), "history"]}
      onPick={pickMode}
      back={history ? (!readOnly && (editing || long) ? "edit" : "read") : mode === "read" && !readOnly ? "edit" : null}
      items={() => [
        ...(formattable
          ? [
              {
                label: t("rich.asMarkdown"),
                section: "markdown",
                checked: markdown,
                run: () => {
                  docMarkdown.set("on", !markdown)
                  setMarkdown(!markdown)
                  show(null)
                },
              },
            ]
          : []),
        ...tools(),
        ...followersItem(following),
        ...(narrow ? [] : menu()),
      ]}
    />
  )
  const chosen = (what: "pick" | "note") => {
    const host = root.current?.querySelector<HTMLElement>("[data-quote-to]")
    const selection = document.getSelection()
    if (!host || !selection || selection.isCollapsed || !host.contains(selection.anchorNode)) return null
    return passageHosts.get(host)?.[what]?.(selection.getRangeAt(0), selection.toString()) ?? null
  }
  const trail = (
    <DocTrail
      doc={doc}
      taskId={task.id}
      writing={mode === "edit"}
      followers={<FollowersButton {...following} />}
      onNote={history || readOnly ? undefined : () => (chosen("note") ?? (() => toast(t("docNotes.selectFirst"))))()}
      onSend={() => (chosen("pick") ?? (() => void addToMessage(model, latest.current, `${source.path()} `, true)))()}
      onShare={shareSaved(model, latest.current, name)}
    />
  )
  const aside = lead(() => [])
  const text = { doc, label: name, quoteKey: source.key, onQuote: quote, onNote: annotate, marks, goTo }
  return (
    <div ref={root} className={DOC_PAPER} data-doc={name}>
      <SaveAlert doc={doc} />
      <ConflictBar doc={doc} />
      {history ? (
        <DocBelow lead={aside} trail={trail}>
          <DocHistory model={model} task={task} doc={doc} shown={shown} />
        </DocBelow>
      ) : readOnly ? (
        <DocBelow lead={aside} trail={trail}>
          <p className={SIDE_EMPTY}>{t(readOnly === "too-large" ? "docs.tooLarge" : "docs.notText")}</p>
        </DocBelow>
      ) : editing && !long && !markdown ? (
        <DocLinks model={model} taskId={task.id} shown={shown}>
          <RichEditor {...text} lead={lead} trail={trail} />
        </DocLinks>
      ) : editing || long ? (
        <DocBelow lead={aside} trail={trail}>
          <SourceEditor {...text} onTools={setTools} />
          <div className={DOC_TOOLS}>
            <EditorTools tools={tools} />
          </div>
        </DocBelow>
      ) : (
        <div className={RICH}>
          <DocTop trail={trail}>{aside}</DocTop>
          <DocLinks model={model} taskId={task.id} shown={shown}>
            <Rendered
              text={state.text}
              docKey={source.key}
              onQuote={quote}
              onNote={annotate}
              marks={marks}
              goTo={goTo}
            />
          </DocLinks>
        </div>
      )}
      {notesBar}
    </div>
  )
}
