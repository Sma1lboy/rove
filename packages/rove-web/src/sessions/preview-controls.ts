import { type KeyboardEvent, type MouseEvent, type RefObject, useEffect, useMemo, useRef, useState } from "react"
import { useDrawLimit, useRowHandlers } from "../diff/diff-line.tsx"
import { pairRows } from "../diff/diff-paint.ts"
import { useDiffSearch } from "../diff/diff-search.tsx"
import { useSyntax } from "../diff/diff-syntax.ts"
import { nextAfter } from "../diff/diff-viewed.ts"
import { chatReference, noteRange, noteTarget } from "../diff/diff.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { openDiff } from "../panels/panel-state.ts"
import { type Note, locate } from "../review/review-notes.ts"
import { useStore } from "../store.ts"
import { termFor } from "../terminal/term-control.ts"
import { useNoteComposer } from "../transcript/note-composer.tsx"
import { type Preview, activeStream, toast } from "../ui.ts"
import type { PreviewData } from "./preview-data.ts"
import { bridgeError } from "./preview-load.ts"

export function usePreviewControls(args: {
  model: AppModel
  view: Preview
  data: PreviewData
  touch: boolean
  host: RefObject<HTMLDivElement | null>
  onClose: () => void
}) {
  const { model, view, data, touch, host, onClose } = args
  const { rows, shown, stats, placed, isDiff, setFold, toggleFold, toggleViewed, refreshNotes, reload } = data
  const c = model.client
  const [cursor, setCursor] = useState(0)
  const [anchor, setAnchor] = useState<number | null>(null)
  const [picked, setPicked] = useState(false)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (shown.includes(cursor)) return
    let i = cursor
    while (i > 0 && rows[i]?.kind !== "file") i--
    setCursor(i)
    setAnchor(null)
  }, [shown, cursor, rows])

  const scrolled = useRef(false)
  useEffect(() => {
    if (!scrolled.current) {
      scrolled.current = true
      return
    }
    host.current?.querySelector(`[data-row="${cursor}"]`)?.scrollIntoView({ block: "nearest" })
  }, [cursor, host])

  const target = noteTarget(rows, cursor, anchor)
  const composer = useNoteComposer({
    client: c,
    taskId: view.taskId,
    rows,
    target,
    onSaved: (added) => {
      if (added) {
        setAnchor(null)
        setPicked(false)
      }
      refreshNotes()
    },
    focusView: () => host.current?.focus(),
  })

  const showNote = (note: Note) => {
    const at = locate(note, rows)
    const header = rows.findIndex((row) => row.kind === "file" && row.path === note.filePath)
    if (at) {
      setFold([note.filePath], false)
      setCursor(at.first)
    } else if (view.path === "." && header >= 0) setCursor(header)
    else if (view.path !== note.filePath && view.path !== ".")
      openDiff({ taskId: view.taskId, path: note.filePath, scope: view.scope })
    setAnchor(null)
    setPicked(false)
  }

  const editNote = (note: Note) => {
    showNote(note)
    if (view.path === "." || view.path === note.filePath) composer.edit(note)
  }

  const dropNote = (note: Note) =>
    void c
      .request("review.remove", { taskId: view.taskId, id: note.id })
      .then(refreshNotes)
      .catch((e) => toast(bridgeError(e).message, "error"))

  const stream = useStore(activeStream)
  const askInChat = () => {
    const range = noteRange(rows, cursor, anchor)
    if (!range) return
    if (!stream?.startsWith(`${view.taskId}::`)) {
      toast(t("files.mentionNoEngine"), "error")
      return
    }
    void c
      .request("term.input", { stream, data: chatReference(range) })
      .then(() => {
        setAnchor(null)
        termFor(stream)?.focus()
      })
      .catch((e) => toast(e instanceof Error ? e.message : String(e), "error"))
  }

  const send = () => {
    setSending(true)
    void c
      .request<{ sent: number; delivered: boolean; reason?: string }>("review.send", model.engineTarget(view.taskId))
      .then((r) => {
        toast(
          r.delivered ? t("preview.sent", { count: r.sent }) : t("preview.notSent", { reason: r.reason ?? "" }),
          r.delivered ? "info" : "error",
        )
        refreshNotes()
      })
      .catch((e) => toast(e instanceof Error ? e.message : String(e), "error"))
      .finally(() => setSending(false))
  }

  const goto = (next: number | null) => {
    if (next === null) return
    const path = rows[next]?.path
    if (path && rows[next]?.kind !== "file") setFold([path], false)
    setCursor(next)
    setAnchor(null)
    setPicked(false)
  }
  const jumpFile = () => goto(nextAfter([...stats.keys()], cursor))
  const jumpComment = () =>
    goto(
      nextAfter(
        placed.flatMap(({ at }) => (at ? [at.first] : [])).sort((a, b) => a - b),
        cursor,
      ),
    )

  const search = useDiffSearch(rows, cursor, goto)
  const syntax = useSyntax(rows)
  const pairs = useMemo(() => pairRows(rows), [rows])
  const draw = useDrawLimit(shown.length, shown.indexOf(cursor))
  const step = (by: 1 | -1) =>
    setCursor((cur) => {
      const at = Math.max(0, shown.indexOf(cur))
      return shown[Math.min(shown.length - 1, Math.max(0, at + by))] ?? cur
    })

  const onKey = (e: KeyboardEvent) => {
    const k = e.key
    if (k === "j" || k === "ArrowDown") step(1)
    else if (k === "k" || k === "ArrowUp") step(-1)
    else if (k === "v") {
      setAnchor((a) => (a === null ? cursor : null))
      setPicked(true)
    } else if (k === "c" && !e.ctrlKey) composer.add()
    else if (k === "x") {
      const hit = placed.find(({ at }) => at && cursor >= at.first && cursor <= at.last)
      if (hit) dropNote(hit.note)
    } else if (k === "s") send()
    else if (k === "z") {
      const path = rows[cursor]?.path
      if (path && isDiff) toggleFold(path)
    } else if (k === "r") reload()
    else if (k === "/") search.input.current?.focus()
    else if (k === "q" || k === "Escape") onClose()
    else if (e.ctrlKey && !e.metaKey && k.toLowerCase() === "c" && !window.getSelection()?.toString()) onClose()
    else return
    e.preventDefault()
  }

  const selectDragged = () => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed) return
    const rowOf = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>("[data-row]")
    const from = rowOf(sel.anchorNode)
    const to = rowOf(sel.focusNode)
    if (!from || !to) return
    setAnchor(Number(from.dataset.row))
    setCursor(Number(to.dataset.row))
    setPicked(true)
  }

  const stable = useRowHandlers({
    rowClick: (i: number, e: MouseEvent) => {
      if (window.getSelection()?.isCollapsed === false) return
      if (e.shiftKey) setAnchor((a) => a ?? cursor)
      else if (!touch || anchor === null) setAnchor(null)
      setCursor(i)
      setPicked(true)
    },
    fileClick: (i: number, path: string | null) => {
      setCursor(i)
      setAnchor(null)
      setPicked(false)
      if (path) toggleFold(path)
    },
    viewedClick: toggleViewed,
    editNote,
  })
  const lo = anchor === null ? cursor : Math.min(anchor, cursor)
  const hi = anchor === null ? cursor : Math.max(anchor, cursor)

  return {
    cursor,
    anchor,
    setAnchor,
    picked,
    sending,
    target,
    composer,
    showNote,
    editNote,
    dropNote,
    askInChat,
    send,
    jumpFile,
    jumpComment,
    search,
    syntax,
    pairs,
    draw,
    onKey,
    selectDragged,
    stable,
    lo,
    hi,
  }
}
