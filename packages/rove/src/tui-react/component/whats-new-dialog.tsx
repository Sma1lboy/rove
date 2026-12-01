/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import type { ScrollBoxRenderable } from "@opentui/core"
import {
  CURRENT_VERSION,
  type ReleaseNotesRangeItem,
  fetchReleaseNotesRange,
  releasePageUrl,
} from "@sma1lboy/rove-core/version.ts"
import { useEffect, useRef, useState } from "react"
import { useTheme } from "../context/theme"
import { currentLang, useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { type DialogContext, useDialog, useDialogPaddingX } from "../ui/dialog"
import { ReleaseNotesBody } from "./release-notes"

export function WhatsNewDialogView(props: {
  from: string
  onClose: () => void
  fetchNotes?: typeof fetchReleaseNotesRange
}) {
  const { theme } = useTheme()
  const t = useT()
  const padX = useDialogPaddingX()
  const [notes, setNotes] = useState<ReleaseNotesRangeItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let live = true
    const load = props.fetchNotes ?? fetchReleaseNotesRange
    void load({ current: props.from, latest: CURRENT_VERSION, locale: currentLang() }).then((fetched) => {
      if (!live) return
      setNotes(fetched)
      setLoading(false)
    })
    return () => {
      live = false
    }
  }, [props.from, props.fetchNotes])

  const scrollRef = useRef<ScrollBoxRenderable | null>(null)
  const scrollBy = (lines: number): void => {
    const scroll = scrollRef.current
    if (!scroll) return
    scroll.scrollTo({ x: 0, y: Math.max(0, scroll.scrollTop + lines) })
  }
  const scrollToEdge = (edge: "top" | "bottom"): void => {
    const scroll = scrollRef.current
    if (!scroll) return
    scroll.scrollTo({ x: 0, y: edge === "top" ? 0 : Number.MAX_SAFE_INTEGER })
  }

  useBindings(() => ({
    bindings: [
      { key: "q", cmd: props.onClose },
      { key: "up", cmd: () => scrollBy(-1) },
      { key: "down", cmd: () => scrollBy(1) },
      { key: "pageup", cmd: () => scrollBy(-(scrollRef.current?.viewport.height ?? 10)) },
      { key: "pagedown", cmd: () => scrollBy(scrollRef.current?.viewport.height ?? 10) },
      { key: "home", cmd: () => scrollToEdge("top") },
      { key: "end", cmd: () => scrollToEdge("bottom") },
    ],
  }))

  const url = notes[0]?.url ?? releasePageUrl(CURRENT_VERSION)

  return (
    <box paddingLeft={padX} paddingRight={padX} gap={1} flexShrink={1}>
      <box flexDirection="column" gap={0} flexShrink={0}>
        <box flexDirection="row" justifyContent="space-between">
          <text attributes={TextAttributes.BOLD} fg={theme.text} wrapMode="none">
            {t("update.whatsNew.title")}
          </text>
          <box flexDirection="row" gap={2} flexShrink={0}>
            <text fg={theme.textMuted} attributes={TextAttributes.DIM} wrapMode="none">
              {t("help.scrollKeys")}
            </text>
            <text fg={theme.textMuted} wrapMode="none" onMouseUp={props.onClose}>
              {t("update.whatsNew.closeHint")}
            </text>
          </box>
        </box>
        <text fg={theme.accent} wrapMode="word">
          {t("update.whatsNew.upgraded", { from: props.from, to: CURRENT_VERSION })}
        </text>
      </box>
      <scrollbox
        ref={(r: ScrollBoxRenderable | null) => {
          scrollRef.current = r
        }}
        flexShrink={1}
        flexGrow={1}
        stickyScroll={false}
        verticalScrollbarOptions={{
          trackOptions: { backgroundColor: theme.backgroundDialog, foregroundColor: theme.borderActive },
        }}
      >
        <box flexDirection="column" paddingRight={1} paddingBottom={1} gap={1}>
          {loading ? <text fg={theme.textMuted}>{t("update.loadingNotes")}</text> : null}
          {!loading && notes.length === 0 ? (
            <text fg={theme.textMuted} wrapMode="word">
              {t("update.whatsNew.notesUnavailable")}
            </text>
          ) : null}
          {notes.map((release) => (
            <box key={release.version} flexDirection="column" gap={0}>
              <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none">
                v{release.version}
              </text>
              <ReleaseNotesBody body={release.body} />
            </box>
          ))}
        </box>
      </scrollbox>
      <box paddingBottom={1} flexShrink={0}>
        <text fg={theme.textMuted} attributes={TextAttributes.DIM} wrapMode="none">
          {t("update.whatsNew.sourceHint", { url })}
        </text>
      </box>
    </box>
  )
}

function show(
  dialog: DialogContext,
  opts: { from: string; onClosed: () => void; fetchNotes?: typeof fetchReleaseNotesRange },
): void {
  dialog.replace(
    () => (
      <WhatsNewDialogView
        from={opts.from}
        onClose={() => dialog.clear()}
        {...(opts.fetchNotes ? { fetchNotes: opts.fetchNotes } : {})}
      />
    ),
    opts.onClosed,
  )
  dialog.setSize("medium")
}

const WhatsNewDialog = { show }

export function useWhatsNewDialog(
  from: string | null,
  onClosed: () => void,
  fetchNotes?: typeof fetchReleaseNotesRange,
): void {
  const dialog = useDialog()
  const opened = useRef(false)
  useEffect(() => {
    if (from === null || opened.current) return
    opened.current = true
    WhatsNewDialog.show(dialog, { from, onClosed, ...(fetchNotes ? { fetchNotes } : {}) })
  }, [from, dialog, onClosed, fetchNotes])
}
