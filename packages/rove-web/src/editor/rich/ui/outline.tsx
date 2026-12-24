import { Button, buttonClass } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { CLIP, EMPTY_NOTE, MENU, rowClass } from "@sma1lboy/rove-ui/popover-recipes.ts"
import { Popover } from "@sma1lboy/rove-ui/popover.tsx"
import type { Editor } from "@tiptap/core"
import { useRef } from "react"
import { t } from "../../../i18n/index.ts"
import { scrollToPos } from "../plugins/offscreen.ts"
import { useTextEscape } from "./text-escape.ts"

export interface Heading {
  readonly pos: number
  readonly level: number
  readonly text: string
}

export function headings(editor: Editor): Heading[] {
  const out: Heading[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "heading" && node.textContent.trim())
      out.push({ pos, level: node.attrs.level, text: node.textContent })
    return !node.isTextblock
  })
  return out
}

export function goToHeading(editor: Editor, { pos }: Heading, focus: boolean): void {
  if (editor.isEditable) editor.commands.setTextSelection(pos + 1)
  if (focus) editor.view.focus()
  scrollToPos(editor.view, pos + 1, "start")
}

function TextEscape({ editor, close }: { editor: Editor; close: () => void }) {
  useTextEscape(editor, "outline", close)
  return null
}

export function Outline({ editor, className }: { editor: Editor; className: string }) {
  const typing = useRef(false)
  return (
    <Popover
      label={<Icon name="list-tree" />}
      title={t("rich.outline")}
      align="end"
      className={className || buttonClass()}
      button={{ "aria-label": t("rich.outline") }}
      onOpen={() => {
        typing.current = editor.view.hasFocus()
      }}
    >
      {(close) => {
        const rows = headings(editor)
        const top = Math.min(...rows.map((row) => row.level))
        const { from } = editor.state.selection
        const here = rows.filter((row) => row.pos < from).length - 1
        return (
          <nav className={MENU} aria-label={t("rich.outline")}>
            <TextEscape editor={editor} close={close} />
            {rows.length === 0 && <p className={`${EMPTY_NOTE} text-muted-foreground`}>{t("rich.noHeadings")}</p>}
            {rows.map((row, i) => (
              <Button
                variant="row"
                key={row.pos}
                className={`${rowClass({ cursor: i === here })} flex-none hover:bg-accent`}
                aria-current={i === here}
                style={{ paddingLeft: 8 + (row.level - top) * 14 }}
                onClick={(e) => {
                  const focus = typing.current || e.detail === 0
                  close()
                  requestAnimationFrame(() => goToHeading(editor, row, focus))
                }}
              >
                <span className={CLIP}>{row.text}</span>
              </Button>
            ))}
          </nav>
        )
      }}
    </Popover>
  )
}
