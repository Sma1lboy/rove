import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { INPUT, TEXTAREA } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { useGrow } from "@sma1lboy/rove-ui/grow.ts"
import { type ReactNode, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import type { DiffRow, NoteTarget } from "../diff/diff.ts"
import { t } from "../i18n/index.ts"
import { type Note, locate, noteLabel, quoteRows } from "../review/review-notes.ts"
import { bridgeError } from "../sessions/preview-load.ts"
import { OLD_GUTTER, diffRowClass } from "../ui/review/diff-row.ts"

type Composing = { readonly kind: "add"; readonly target: NoteTarget } | { readonly kind: "edit"; readonly note: Note }

export interface NoteComposerHandle {
  readonly node: ReactNode
  readonly row: number | null
  readonly editId: string | undefined
  add: () => void
  edit: (note: Note) => void
}

export function useNoteComposer(o: {
  client: BridgeClient
  taskId: string
  rows: readonly DiffRow[]
  target: NoteTarget | null
  onSaved: (added: boolean) => void
  focusView: () => void
}): NoteComposerHandle {
  const [composing, setComposing] = useState<Composing | null>(null)
  const close = () => {
    setComposing(null)
    o.focusView()
  }
  const save = async (body: string) => {
    if (!composing) return
    if (composing.kind === "add") {
      const { target } = composing
      await o.client.request("review.add", {
        taskId: o.taskId,
        filePath: target.path,
        line: target.line,
        ...(target.startLine ? { startLine: target.startLine } : {}),
        code: quoteRows(o.rows, target.first, target.last),
        body,
      })
    } else {
      await o.client.request("review.edit", { taskId: o.taskId, id: composing.note.id, body }).catch((e) => {
        throw bridgeError(e)
      })
    }
    o.onSaved(composing.kind === "add")
    close()
  }
  const node = composing && (
    <NoteComposer
      location={
        composing.kind === "add"
          ? noteLabel({
              filePath: composing.target.path,
              startLine: composing.target.startLine,
              line: composing.target.line,
            })
          : noteLabel(composing.note)
      }
      {...(composing.kind === "edit" ? { initial: composing.note.body } : {})}
      onSubmit={save}
      onCancel={close}
    />
  )
  return {
    node,
    row: !composing
      ? null
      : composing.kind === "add"
        ? composing.target.last
        : (locate(composing.note, o.rows)?.last ?? -1),
    editId: composing?.kind === "edit" ? composing.note.id : undefined,
    add: () => o.target && setComposing({ kind: "add", target: o.target }),
    edit: (note) => setComposing({ kind: "edit", note }),
  }
}

export function NoteComposer(props: {
  location: string
  initial?: string
  onSubmit: (body: string) => Promise<void>
  onCancel: () => void
}) {
  const [value, setValue] = useState(props.initial ?? "")
  const grow = useGrow(value)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const editing = props.initial !== undefined
  const body = value.trim()
  const submit = async () => {
    if (!body || busy) return
    setBusy(true)
    setError(null)
    try {
      await props.onSubmit(body)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }
  return (
    <div
      className={diffRowClass("note", { cursor: false, noted: false })}
      onKeyDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <span className={OLD_GUTTER} />
      <span />
      <span className="text-primary">
        <Mark is="dot" />
      </span>
      <div className="flex min-w-0 flex-col gap-1.5 whitespace-normal">
        <textarea
          ref={grow}
          className={`${INPUT} ${TEXTAREA} font-mono`}
          aria-label={t(editing ? "review.noteEditOn" : "review.noteOn", { location: props.location })}
          // biome-ignore lint/a11y/noAutofocus: opened by the reviewer's own click or key, for typing
          autoFocus
          rows={3}
          value={value}
          disabled={busy}
          onChange={(e) => setValue(e.target.value)}
          onFocus={(e) => e.currentTarget.setSelectionRange(value.length, value.length)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              void submit()
            } else if (e.key === "Escape") {
              e.preventDefault()
              props.onCancel()
            }
          }}
        />
        <ErrorLine className="m-0">{error}</ErrorLine>
        <div className="flex items-center gap-3">
          <Button hit="tight" disabled={busy || !body} onClick={() => void submit()}>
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
