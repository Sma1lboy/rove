import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { INPUT, TEXTAREA } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import type { DiffRow, NoteTarget } from "../diff/diff.ts"
import { t } from "../i18n/index.ts"
import {
  type NoteDraft,
  closeNoteDraft,
  draftText,
  draftTouched,
  leaveNoteDraft,
  noteDrafts,
  openNoteDraft,
  revealNoteBox,
  typeNoteDraft,
} from "../review/note-drafts.ts"
import { type Note, anchorOf, draftRow, locate, noteLabel, placeNow } from "../review/review-notes.ts"
import { bridgeError } from "../sessions/preview-load.ts"
import { createStore, useSelector, useStore } from "../store.ts"
import { composing } from "../terminal/composer/ime.ts"
import { toast } from "../ui.ts"
import { OLD_GUTTER, diffRowClass } from "../ui/review/diff-row.ts"
import { usePromptField } from "./prompt-field.ts"

const NO_DRAFTS: readonly NoteDraft[] = []

let caretFor: { readonly key: string; readonly at?: readonly [number, number] } | null = null

const CLAIM_MS = 3000
const saving = createStore<ReadonlySet<string>>(new Set())

function claimCaret(key: string): void {
  const claim = { key }
  caretFor = claim
  window.setTimeout(() => {
    if (caretFor === claim) caretFor = null
  }, CLAIM_MS)
}

const boxOf = (host: HTMLElement | null, key: string) =>
  host?.querySelector<HTMLTextAreaElement>(`[data-note-draft="${key}"]`)

export function useNoteComposer(o: {
  client: BridgeClient
  taskId: string
  path: string
  rows: readonly DiffRow[]
  notes: readonly Note[]
  target: NoteTarget | null
  off: boolean
  host: RefObject<HTMLElement | null>
  onSaved: (added: boolean) => void
}) {
  const all = useStore(noteDrafts)
  const drafts = useMemo(
    () => (o.off ? NO_DRAFTS : all.filter((draft) => draft.taskId === o.taskId)),
    [all, o.off, o.taskId],
  )
  const placed = useMemo(() => drafts.map((draft) => ({ draft, row: draftRow(draft, o.rows) })), [drafts, o.rows])
  const shown = useMemo(
    () => placed.filter(({ draft, row }) => !draft.closed || row === null).map(({ draft }) => draft),
    [placed],
  )
  const editing = useMemo(() => new Set(shown.flatMap((draft) => draft.noteId ?? [])), [shown])

  const close = (key: string, drop = closeNoteDraft) => {
    const active = document.activeElement
    const here = !active || active === document.body || o.host.current?.contains(active)
    drop(key)
    if (here) o.host.current?.focus()
  }
  const open = (draft: NoteDraft) => {
    const box = boxOf(o.host.current, draft.key)
    if (box) {
      box.focus()
      return revealNoteBox(box)
    }
    claimCaret(draft.key)
    openNoteDraft(draft)
  }
  const discard = (draft: NoteDraft) => {
    const text = draftText(draft)
    const undo = draftTouched(draft)
    close(draft.key)
    if (undo)
      toast(t("review.discarded", { location: noteLabel(draft) }), "info", {
        label: t("review.restoreNote"),
        run: () => openNoteDraft(draft, text),
      })
  }
  const save = async (draft: NoteDraft, body: string) => {
    const sent = o.notes.some((note) => note.id === draft.noteId && note.sentAt !== undefined)
    const add = () =>
      o.client
        .request(
          "review.add", // act-ok: 3 note editor shows saving
          { taskId: o.taskId, ...placeNow(draft, o.rows), body },
        )
        .catch((err) => {
          throw bridgeError(err)
        })
    if (draft.noteId === undefined || sent) await add()
    else
      await o.client
        .request(
          "review.edit", // act-ok: 3 note editor shows saving
          { taskId: o.taskId, id: draft.noteId, body },
        )
        .catch((err) => {
          if (err instanceof BridgeRequestError && err.code === "NOT_FOUND") return add()
          throw bridgeError(err)
        })
    o.onSaved(draft.noteId === undefined)
    close(draft.key)
  }
  const newKey = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

  const box = ({ draft }: { readonly draft: NoteDraft }): ReactNode => (
    <NoteComposer
      key={draft.key}
      draft={draft}
      adrift={locate(draft, o.rows) === null}
      onSubmit={(body) => save(draft, body)}
      onCancel={() => discard(draft)}
      onLeave={() => (locate(draft, o.rows) === null ? discard(draft) : close(draft.key, leaveNoteDraft))}
    />
  )
  const boxes = (row: number | null): ReactNode => {
    const here = placed.filter(
      ({ draft, row: at }) =>
        at === row && shown.includes(draft) && (row !== null || o.path === "." || o.path === draft.filePath),
    )
    return here.length > 0 ? here.map(box) : undefined
  }
  return {
    drafts: shown,
    editing,
    boxes,
    open,
    discard,
    add: () => {
      const { target } = o
      if (!target) return
      const here = placed.find(({ draft, row }) => draft.noteId === undefined && row === target.last)
      if (here) return open(here.draft)
      open({
        key: newKey(),
        taskId: o.taskId,
        filePath: target.path,
        line: target.line,
        ...(target.startLine ? { startLine: target.startLine } : {}),
        ...anchorOf(o.rows, target.first, target.last),
        from: "",
      })
    },
    edit: (note: Note) => {
      const { id, body, filePath, line, startLine, code } = note
      open(
        drafts.find((draft) => draft.noteId === id) ?? {
          key: newKey(),
          taskId: o.taskId,
          noteId: id,
          filePath,
          line,
          ...(startLine === undefined ? {} : { startLine }),
          ...(code ? { code } : {}),
          from: body,
        },
      )
    },
  }
}

function NoteComposer(props: {
  draft: NoteDraft
  adrift: boolean
  onSubmit: (body: string) => Promise<void>
  onCancel: () => void
  onLeave: () => void
}) {
  const { draft } = props
  const { key } = draft
  const [value, setValue] = useState(() => draftText(draft))
  const field = useRef<HTMLTextAreaElement>(null)
  const grow = useGrow(value, field)
  const [opened] = useState(() => caretFor?.key === key && caretFor.at === undefined)
  const busy = useSelector(saving, (keys) => keys.has(key))
  const [error, setError] = useState<string | null>(null)
  const editing = draft.noteId !== undefined
  const body = value.trim()
  const location = noteLabel(draft)

  useLayoutEffect(() => {
    const box = field.current
    if (!box) return
    if (caretFor?.key === key) {
      const [from, to] = caretFor.at ?? [box.value.length, box.value.length]
      const fresh = caretFor.at === undefined
      box.focus({ preventScroll: !fresh })
      box.setSelectionRange(from, to)
      if (fresh) requestAnimationFrame(() => revealNoteBox(box))
      caretFor = null
    }
    return () => {
      if (document.activeElement !== box) return
      const held = { key, at: [box.selectionStart, box.selectionEnd] as const }
      caretFor = held
      queueMicrotask(() => {
        if (caretFor === held) caretFor = null
      })
    }
  }, [key])

  const submit = async () => {
    if (!body || saving.get().has(key)) return
    saving.set(new Set([...saving.get(), key]))
    setError(null)
    try {
      await props.onSubmit(body)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      saving.set(new Set([...saving.get()].filter((other) => other !== key)))
    }
  }
  const typing = usePromptField({
    onChange: (next) => {
      setValue(next)
      typeNoteDraft(key, next)
    },
    onEnter: () => void submit(),
  })
  return (
    <div
      data-note-box=""
      className={`${diffRowClass("note", { cursor: false, noted: false })} scroll-mt-9 scroll-mb-2 ${opened ? "motion-safe:animate-fade-in" : ""}`}
      onKeyDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <span className={OLD_GUTTER} />
      <span />
      <span className="text-primary">
        <Mark is="dot" />
      </span>
      <div className="flex min-w-0 flex-col gap-2 whitespace-normal">
        {props.adrift && (
          <div className="flex min-w-0 flex-col gap-0.5 text-muted-foreground">
            <span className="font-sans wrap-anywhere">{t("review.adrift", { location })}</span>
            {draft.code && <code className="line-clamp-3 whitespace-pre-wrap wrap-anywhere">{draft.code}</code>}
          </div>
        )}
        <textarea
          ref={grow}
          data-note-draft={key}
          className={`${INPUT} ${TEXTAREA} font-mono`}
          aria-label={t(editing ? "review.noteEditOn" : "review.noteOn", { location })}
          rows={3}
          value={value}
          disabled={busy}
          onChange={typing.onChange}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || composing(e)) return typing.onKeyDown(e)
            e.preventDefault()
            props.onLeave()
          }}
        />
        <ErrorLine>{error}</ErrorLine>
        <div className="flex items-center gap-3">
          <Button hit="tight" busy={busy} disabled={!body} onClick={() => void submit()}>
            {t(editing ? "review.noteSave" : "review.noteAdd")}
          </Button>
          <Button hit="tight" className="text-muted-foreground" disabled={busy} onClick={props.onCancel}>
            {t("review.noteCancel")}
          </Button>
        </div>
      </div>
    </div>
  )
}
