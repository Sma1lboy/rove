import type { Editor } from "@tiptap/core"
import { useEffect } from "react"
import { createPortal } from "react-dom"
import { t } from "../../../i18n/index.ts"
import { DocTool, openBelow } from "../../../ui/controls/doc-bar.tsx"
import { DOC_BUBBLE, DOC_BUBBLE_RULE } from "../../../ui/controls/doc-paper.ts"
import { type Block, setBlock } from "../blocks.ts"
import { editLink, linkMenu } from "../link-actions.tsx"
import type { OpenPath } from "../links.ts"
import { SELECTION_BAR, showsBar } from "../shows-bar.ts"
import { MARKS, useHeld } from "./held.ts"

const TYPES = ["tasks", "bullets", "numbers", "quote", "code", "h1", "h2", "h3", "text"] as const
const ORDER: readonly Block[] = ["text", "h1", "h2", "h3", "bullets", "numbers", "tasks", "quote", "code"]

export const typeOf = (on: readonly string[]): Block => TYPES.find((block) => on.includes(block)) ?? "text"

export function SelectionBar(props: {
  editor: Editor
  host: HTMLElement
  openPath: OpenPath | null
  onNote?: () => void
  onQuote?: () => void
}) {
  const { editor, host, onNote, onQuote } = props
  const { on, off } = useHeld(editor)
  const type = typeOf(on)
  const marks = !off.includes("marks")
  useEffect(() => {
    let down = false
    const say = (what: string) => editor.view.dispatch(editor.state.tr.setMeta(SELECTION_BAR, what))
    const press = () => {
      down = true
      host.dataset.wait = ""
    }
    const release = () => {
      if (!down) return
      down = false
      delete host.dataset.wait
      setTimeout(() => !editor.isDestroyed && showsBar(editor) && say("updatePosition"))
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing && host.isConnected) say("hide")
    }
    const { dom } = editor.view
    dom.addEventListener("pointerdown", press)
    dom.addEventListener("keydown", key)
    window.addEventListener("pointerup", release, true)
    window.addEventListener("pointercancel", release, true)
    return () => {
      dom.removeEventListener("pointerdown", press)
      dom.removeEventListener("keydown", key)
      window.removeEventListener("pointerup", release, true)
      window.removeEventListener("pointercancel", release, true)
    }
  }, [editor, host])
  return createPortal(
    <div
      className={DOC_BUBBLE}
      role="toolbar"
      aria-label={t("rich.tools")}
      data-selection-bar=""
      onMouseDown={(e) => e.preventDefault()}
    >
      {marks &&
        MARKS.map(([mark, icon, label]) => (
          <DocTool
            key={mark}
            look="bubble"
            icon={icon}
            label={t(label)}
            on={on.includes(`mark:${mark}`)}
            onClick={() => void editor.chain().focus().toggleMark(mark).run()}
          />
        ))}
      {marks && (
        <DocTool
          look="bubble"
          icon="link"
          label={t("rich.link")}
          on={on.includes("mark:link")}
          onClick={(e) =>
            on.includes("mark:link") ? linkMenu(editor, e.currentTarget, props.openPath) : editLink(editor)
          }
        />
      )}
      {!on.includes("table") && (
        <DocTool
          look="bubbleWords"
          menu
          label={t("rich.turnInto")}
          text={t(`rich.blocks.${type}`)}
          onClick={(e) =>
            openBelow(
              e,
              ORDER.filter((block) => !off.includes(block)).map((block) => ({
                label: t(`rich.blocks.${block}`),
                checked: block === type,
                run: () => block !== type && setBlock(editor, block),
              })),
            )
          }
        />
      )}
      {(onNote || onQuote) && <span className={DOC_BUBBLE_RULE} />}
      {onNote && (
        <DocTool
          look="bubbleWords"
          icon="message-plus"
          label={t("docNotes.actionTitle")}
          text={t("rich.comment")}
          onClick={onNote}
        />
      )}
      {onQuote && <DocTool look="bubble" icon="send" label={t("quote.action")} onClick={onQuote} />}
    </div>,
    host,
  )
}
