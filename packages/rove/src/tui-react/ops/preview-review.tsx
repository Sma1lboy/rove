/** @jsxImportSource @opentui/react */

import { CodeRenderable, type DiffRenderable, type RGBA } from "@opentui/core"
import { bindByIds, findBinding } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { currentPrefixConfiguration } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { shortcutCaption } from "@sma1lboy/rove-client/keys/shortcut-reveal.ts"
import {
  type DiffReviewApi,
  type DiffRow,
  type ReviewPaintKind,
  commentAtRow,
  commentRange,
  computeReviewPaint,
  unifiedDiffRows,
  unsentComments,
} from "@sma1lboy/rove-core/worktree/diff-comments.ts"
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react"
import { getDraft, loadDrafts, setDraft } from "../../state/drafts"
import { mixInk } from "../../tui/lib/breathe"
import { followScrollTop } from "../../tui/panes/filetree/pane-core"
import { RenameTaskDialog } from "../component/rename-task-dialog"
import { useKeymapVersion } from "../context/keybindings"
import { useOptionalFocus } from "../context/focus"
import { useNotifications } from "../context/notifications"
import { type Theme, useTheme } from "../context/theme"
import { useT } from "../i18n"
import { currentBindingReachability, useBindingStackVersion, useBindings } from "../lib/keymap"
import { useLatest } from "../lib/use-latest"
import { useDialog } from "../ui/dialog"

function reviewKeyCaps(): Record<string, string> {
  const first = (id: string, count = 1): string =>
    (findBinding(`diff.review.${id}`)?.keys ?? []).slice(0, count).join("/") || "—"
  return {
    move: first("cursor", 2),
    range: first("range"),
    note: first("note"),
    drop: first("drop"),
    send: first("send"),
    reload: first("reload"),
  }
}

function findCodeRenderable(diff: DiffRenderable): CodeRenderable | null {
  const stack = [...diff.getChildren()]
  while (stack.length > 0) {
    const r = stack.pop()
    if (r instanceof CodeRenderable) return r
    if (r) stack.push(...r.getChildren())
  }
  return null
}

type RowColor = { gutter: RGBA; content: RGBA }

const GUTTER_TINT = 0.4
const CONTENT_TINT = 0.16

function rowColor(diff: DiffRenderable, row: DiffRow | undefined): RowColor {
  if (row?.kind === "add") return { gutter: diff.addedLineNumberBg, content: diff.addedContentBg ?? diff.addedBg }
  if (row?.kind === "del") return { gutter: diff.removedLineNumberBg, content: diff.removedContentBg ?? diff.removedBg }
  return { gutter: diff.lineNumberBg, content: diff.contextContentBg ?? diff.contextBg }
}

function paintColor(kind: ReviewPaintKind, theme: Theme, own: RowColor): RowColor {
  const tint = (ink: RGBA, base: RGBA, share: number) =>
    mixInk(ink, base.a === 0 ? theme.backgroundElement : base, share)
  if (kind === "cursor")
    return { gutter: tint(theme.focusAccent, own.gutter, GUTTER_TINT), content: theme.backgroundElement }
  const ink = kind === "range" ? theme.focusAccent : theme.warning
  return { gutter: tint(ink, own.gutter, GUTTER_TINT), content: tint(ink, own.content, CONTENT_TINT) }
}

function restoreRowColor(diff: DiffRenderable, row: DiffRow | undefined, index: number): void {
  if (row) diff.setLineColor(index, rowColor(diff, row))
  else diff.clearLineColor(index)
}

function DiffReviewFooter(props: {
  comments: readonly { readonly filePath: string; readonly sent?: boolean }[]
  relPath: string
  focused: boolean
  unsent: number
}) {
  const { theme } = useTheme()
  const t = useT()
  useKeymapVersion()
  useBindingStackVersion()
  const focusKey = shortcutCaption({
    bindingId: useOptionalFocus()?.focused === "files" ? "focus.previous" : "focus.next",
    reachability: currentBindingReachability(),
    prefixKey: currentPrefixConfiguration().key,
  })
  const here = props.comments.filter((c) => c.filePath === props.relPath).length
  return (
    <box
      flexDirection="row"
      flexWrap="wrap"
      columnGap={2}
      justifyContent="space-between"
      paddingLeft={1}
      paddingRight={1}
      flexShrink={0}
      backgroundColor={theme.background}
    >
      <text fg={props.unsent > 0 ? theme.warning : theme.textMuted} wrapMode="word">
        {here === props.comments.length
          ? t("ops.preview.review.count", { total: props.comments.length, unsent: props.unsent })
          : t("ops.preview.review.countElsewhere", { here, total: props.comments.length, unsent: props.unsent })}
      </text>
      <text fg={theme.textMuted} wrapMode="word">
        {props.focused
          ? t("ops.preview.review.keysHint", reviewKeyCaps())
          : t("ops.preview.review.focusHint", { key: focusKey ?? t("ops.preview.review.click") })}
      </text>
    </box>
  )
}

export function useDiffReview(args: {
  review: DiffReviewApi | undefined
  relPath: string
  worktree: string
  diffText: string | null
  focused: boolean
  diffRef: RefObject<DiffRenderable | null>
}): { footer: ReactNode } {
  const dialog = useDialog()
  const { theme } = useTheme()
  const t = useT()
  useKeymapVersion()
  const notif = useNotifications()

  const rows = useMemo(() => (args.diffText ? unifiedDiffRows(args.diffText) : []), [args.diffText])
  const enabled = args.review != null && rows.length > 0
  const comments = args.review?.comments ?? []

  const [cursor, setCursor] = useState(0)
  const [anchor, setAnchor] = useState<number | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentionally keyed on the diff identity (text + path), not on values the body reads.
  useEffect(() => {
    setCursor(0)
    setAnchor(null)
  }, [args.diffText, args.relPath])

  const paintedRef = useRef<ReadonlyMap<number, ReviewPaintKind>>(new Map())
  function paint(): void {
    const diff = args.diffRef.current
    if (!diff) return
    const next = computeReviewPaint(rows, cursor, anchor, comments, args.relPath)
    for (const row of paintedRef.current.keys()) if (!next.has(row)) restoreRowColor(diff, rows[row], row)
    for (const [row, kind] of next) diff.setLineColor(row, paintColor(kind, theme, rowColor(diff, rows[row])))
    paintedRef.current = next
    const code = findCodeRenderable(diff)
    if (code) {
      const y = followScrollTop(code.scrollY, code.height, cursor)
      if (y != null) code.scrollY = y
    }
  }
  const paintRef = useLatest(paint)
  // biome-ignore lint/correctness/useExhaustiveDependencies: paintRef reads the latest render; the deps are the paint inputs that must trigger a repaint.
  useEffect(() => {
    if (!enabled) return
    paintRef.current()
    const timer = setTimeout(() => paintRef.current(), 250)
    return () => clearTimeout(timer)
  }, [enabled, rows, cursor, anchor, comments, args.relPath, theme])

  async function promptNote(): Promise<void> {
    const review = args.review
    const range = commentRange(rows, cursor, anchor)
    if (!review || !range) return
    const location =
      range.startLine != null ? `${args.relPath}:${range.startLine}-${range.line}` : `${args.relPath}:${range.line}`
    const side = range.code.startsWith("-") ? "-" : "+"
    const key = `review-note/${args.worktree}/${side}${location}`
    loadDrafts()
    const body = await RenameTaskDialog.show(dialog, getDraft(key), {
      onType: (text) => setDraft(key, text),
      dialogTitle: t("ops.preview.review.noteDialogTitle", { location }),
      fieldLabel: t("ops.preview.review.noteFieldLabel"),
      submitLabel: t("ops.preview.review.noteSubmitLabel"),
      placeholder: t("ops.preview.review.notePlaceholder"),
    })
    if (!body) return
    setDraft(key, "")
    review.add({ filePath: args.relPath, ...range, body })
    setAnchor(null)
  }

  const moveCursor = (delta: number): void => {
    if (rows.length === 0) return
    setCursor((c) => Math.max(0, Math.min(c + delta, rows.length - 1)))
  }
  function sendAll(): void {
    const review = args.review
    if (!review) return
    if (review.send(args.worktree)) return
    notif.notify({ kind: "error", taskId: "", tabId: "", title: t("ops.preview.review.sendNoEngine") })
  }

  function dropNoteAtCursor(): void {
    const note = commentAtRow(rows, cursor, comments, args.relPath)
    if (note) args.review?.remove(note.id)
  }

  useBindings(() => ({
    enabled: enabled && args.focused,
    bindings: bindByIds({
      "diff.review.cursor": (_evt, slot) => moveCursor((slot ?? 0) % 2 === 0 ? 1 : -1),
      "diff.review.range": () => setAnchor((a) => (a == null ? cursor : null)),
      "diff.review.note": () => void promptNote(),
      "diff.review.drop": () => dropNoteAtCursor(),
      "diff.review.send": () => sendAll(),
    }),
  }))

  const footer = enabled ? (
    <DiffReviewFooter
      comments={comments}
      relPath={args.relPath}
      focused={args.focused}
      unsent={unsentComments(comments).length}
    />
  ) : null
  return { footer }
}
