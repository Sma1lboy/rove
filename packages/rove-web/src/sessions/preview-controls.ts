import {
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { deliverToSession } from "../browser/browser-deliver.ts"
import { jumpWaits, takeJump } from "../browser/file-jump.ts"
import { useRowHandlers } from "../diff/diff-line.tsx"
import { pairRows } from "../diff/diff-paint.ts"
import { useDiffSearch } from "../diff/diff-search.tsx"
import { useSyntax } from "../diff/diff-syntax.ts"
import { nextAfter } from "../diff/diff-viewed.ts"
import { chatReference, noteRange, noteTarget } from "../diff/diff.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { openDiff } from "../panels/panel-state.ts"
import type { NoteDraft } from "../review/note-drafts.ts"
import { type Note, type NotePlace, locate, sameRow } from "../review/review-notes.ts"
import { useNoteComposer } from "../transcript/note-composer.tsx"
import { type Preview, toast } from "../ui.ts"
import type { PreviewData } from "./preview-data.ts"
import { bridgeError } from "./preview-load.ts"

const HEAD_SLACK_PX = 24

function nextFile(host: HTMLElement | null, heads: readonly number[], cursor: number): number | null {
  const box = host?.querySelector("[data-diff-scroll]")?.getBoundingClientRect()
  if (!host || !box) return nextAfter(heads, cursor)
  let reading = -1
  let picked = -1
  for (const el of host.querySelectorAll<HTMLElement>("[data-file-top]")) {
    const head = Number(el.dataset.fileTop)
    const { top } = el.getBoundingClientRect()
    if (top <= box.top + HEAD_SLACK_PX) reading = head
    if (head === cursor && top >= box.top && top < box.bottom) picked = head
  }
  return nextAfter(heads, Math.max(reading, picked))
}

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
  const [reveal, setReveal] = useState<{ readonly to?: "start" | "center" }>({})

  useEffect(() => {
    if (shown.includes(cursor)) return
    let i = cursor
    while (i > 0 && rows[i]?.kind !== "file") i--
    setCursor((cur) => (cur === cursor ? i : cur))
    setAnchor(null)
  }, [shown, cursor, rows])

  const seen = useRef({ rows, stay: false })
  useLayoutEffect(() => {
    const was = seen.current.rows
    if (was === rows) return
    seen.current.rows = rows
    const next = sameRow(was, cursor, rows)
    if (next === cursor) return
    seen.current.stay = next !== null
    if (next !== null) setCursor(next)
    setAnchor(null)
    if (was[cursor]?.kind !== "file") setPicked((on) => on && next !== null)
  }, [rows, cursor])

  const { jump } = view
  const ready = !data.stale && rows.length > 0
  useLayoutEffect(() => {
    if (!ready || !jumpWaits(jump)) return
    takeJump(jump)
    const exact = rows.findIndex((row) => row.newNo === jump.line)
    setCursor(exact >= 0 ? exact : rows.length - 1)
    setAnchor(null)
    setPicked(false)
    setReveal({ to: "center" })
  }, [jump, ready, rows])

  const scrolled = useRef(false)
  const revealed = useRef(reveal)
  useEffect(() => {
    if (!scrolled.current && reveal.to !== "center") {
      scrolled.current = true
      return
    }
    scrolled.current = true
    const to = revealed.current === reveal ? undefined : reveal.to
    const stay = seen.current.stay && to !== "center"
    seen.current.stay = false
    if (stay) return
    revealed.current = reveal
    const at =
      host.current?.querySelector(`[data-file-top="${cursor}"]`) ??
      host.current?.querySelector(`[data-row="${cursor}"]`)
    if (to === "center") at?.dispatchEvent(new Event("wheel"))
    const spot = (to === "center" && at?.querySelector("[data-jump]")) || at
    const tall = to === "center" && spot && spot.clientHeight > (spot.closest("[data-diff-scroll]")?.clientHeight ?? 0)
    spot?.scrollIntoView({ block: tall ? "start" : (to ?? "nearest") })
  }, [cursor, host, reveal])

  const target = noteTarget(rows, cursor, anchor)
  const composer = useNoteComposer({
    client: c,
    taskId: view.taskId,
    path: view.path,
    rows,
    notes: data.notes,
    target,
    off: view.borrowed === true,
    host,
    onSaved: (added) => {
      if (added) {
        setAnchor(null)
        setPicked(false)
      }
      refreshNotes()
    },
  })

  const showNote = (note: NotePlace) => {
    const at = locate(note, rows)
    const header = rows.findIndex((row) => row.kind === "file" && row.path === note.filePath)
    if (at) {
      setFold([note.filePath], false)
      setCursor(at.first)
      setReveal({ to: "center" })
    } else if (view.path === "." && header >= 0) setCursor(header)
    else if (view.path !== note.filePath && view.path !== ".")
      openDiff({ taskId: view.taskId, path: note.filePath, scope: view.scope })
    setAnchor(null)
    setPicked(false)
  }

  const editNote = (note: Note) => {
    showNote(note)
    composer.edit(note)
  }

  const showDraft = (draft: NoteDraft) => {
    showNote(draft)
    window.requestAnimationFrame(() => composer.open(draft))
  }

  const dropNotes = async (notes: readonly Note[]) => {
    try {
      for (const note of notes) await c.request("review.remove", { taskId: view.taskId, id: note.id })
    } catch (e) {
      toast(bridgeError(e).message, "error")
    }
    refreshNotes()
  }

  const askInChat = () => {
    const range = noteRange(rows, cursor, anchor)
    if (!range) return
    void deliverToSession(model, view.taskId, { text: chatReference(range), inline: true }).then(
      (delivered) => {
        if (delivered === "none") toast(t("files.mentionNoEngine"), "error")
        if (delivered === "sent") setAnchor(null)
      },
      (e) => toast(e instanceof Error ? e.message : String(e), "error"),
    )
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
  const jumpFile = () => {
    goto(nextFile(host.current, [...stats.keys()], cursor))
    setReveal({ to: "start" })
  }
  const jumpComment = () => {
    goto(
      nextAfter(
        placed.flatMap(({ at }) => (at ? [at.first] : [])).sort((a, b) => a - b),
        cursor,
      ),
    )
    setReveal({ to: "center" })
  }

  const search = useDiffSearch(rows, cursor, goto)
  const syntax = useSyntax(rows)
  const pairs = useMemo(() => pairRows(rows), [rows])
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
    } else if (view.borrowed && (k === "c" || k === "x" || k === "s") && !e.ctrlKey) return
    else if (k === "c" && !e.ctrlKey) composer.add()
    else if (k === "x") {
      const hit = placed.find(({ at }) => at && cursor >= at.first && cursor <= at.last)
      if (hit) void dropNotes([hit.note])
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
      setReveal({})
      if (path) toggleFold(path)
    },
    viewedClick: (path: string) => {
      const header = rows.findIndex((row) => row.kind === "file" && row.path === path)
      if (header >= 0) goto(header)
      setReveal({})
      toggleViewed(path)
    },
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
    showDraft,
    dropNotes,
    askInChat,
    send,
    jumpFile,
    jumpComment,
    search,
    syntax,
    pairs,
    onKey,
    selectDragged,
    stable,
    lo,
    hi,
  }
}
