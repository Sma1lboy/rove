import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import type { Editor } from "@tiptap/core"
import { type MouseEvent, useEffect, useState } from "react"
import { t } from "../../../i18n/index.ts"
import { type MenuItem, menu } from "../../../ui.ts"
import { RICH_BAR, RICH_BAR_END, RICH_BAR_GROUP } from "../../../ui/controls/rich-text.ts"
import { BLOCKS, type Block, canHold, isBlock, setBlock } from "../blocks.ts"
import { type OpenPath, editLink, linkMenu } from "../link-actions.tsx"
import { alignColumn } from "../plugins/tables.ts"
import { Outline } from "./outline.tsx"

const MARKS = [
  ["bold", "bold", "rich.bold"],
  ["italic", "italic", "rich.italic"],
  ["strike", "strikethrough", "rich.strike"],
  ["code", "code", "rich.inlineCode"],
] as const
const LISTS = [
  ["bullets", "list"],
  ["numbers", "list-numbers"],
  ["tasks", "list-check"],
] as const
const STYLES = ["text", "h1", "h2", "h3", "quote", "code"] as const
const INSERTS = ["table", "code", "quote", "rule"] as const

interface Held {
  readonly on: readonly string[]
  readonly off: readonly string[]
}

function heldIn(editor: Editor): Held {
  const on = [
    ...BLOCKS.filter((block) => isBlock(editor, block)),
    ...[...MARKS.map(([mark]) => mark), "link"].filter((mark) => editor.isActive(mark)).map((mark) => `mark:${mark}`),
  ]
  const off = BLOCKS.filter((block) => !canHold(editor, block)) as string[]
  if (!editor.can().undo()) off.push("undo")
  if (!editor.can().redo()) off.push("redo")
  if (editor.isActive("codeBlock") || editor.isActive("sourceBlock")) off.push("marks")
  return { on, off }
}

function useHeld(editor: Editor): Held {
  const [held, setHeld] = useState(() => heldIn(editor))
  useEffect(() => {
    const read = () => {
      const next = heldIn(editor)
      setHeld((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next))
    }
    read()
    editor.on("transaction", read)
    return () => void editor.off("transaction", read)
  }, [editor])
  return held
}

function below(e: MouseEvent<HTMLElement>, items: MenuItem[]): void {
  const target = e.currentTarget
  const box = target.getBoundingClientRect()
  menu.set({ x: box.left, y: box.bottom + 4, target, items, fromKeyboard: e.detail === 0 })
}

function tableItems(editor: Editor): MenuItem[] {
  const run = (go: (chain: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) => () =>
    void go(editor.chain().focus()).run()
  return [
    { label: t("rich.rowAbove"), section: "add", run: run((c) => c.addRowBefore()) },
    { label: t("rich.rowBelow"), section: "add", run: run((c) => c.addRowAfter()) },
    { label: t("rich.columnLeft"), section: "add", run: run((c) => c.addColumnBefore()) },
    { label: t("rich.columnRight"), section: "add", run: run((c) => c.addColumnAfter()) },
    { label: t("rich.alignLeft"), section: "align", run: () => alignColumn(editor, "left") },
    { label: t("rich.alignCenter"), section: "align", run: () => alignColumn(editor, "center") },
    { label: t("rich.alignRight"), section: "align", run: () => alignColumn(editor, "right") },
    { label: t("rich.deleteRow"), section: "delete", run: run((c) => c.deleteRow()) },
    { label: t("rich.deleteColumn"), section: "delete", run: run((c) => c.deleteColumn()) },
    { label: t("rich.deleteTable"), section: "delete", run: run((c) => c.deleteTable()) },
  ]
}

function Tool(props: {
  icon: IconName
  label: string
  on?: boolean
  off?: boolean
  onClick: (e: MouseEvent<HTMLButtonElement>) => void
}) {
  return (
    <Button
      variant={props.on ? "iconOn" : "icon"}
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.on}
      disabled={props.off}
      onClick={props.onClick}
    >
      <Icon name={props.icon} />
    </Button>
  )
}

export function Toolbar(props: { editor: Editor; onFind: () => void; openPath?: OpenPath }) {
  const { editor } = props
  const { on, off } = useHeld(editor)
  const blockItem = (block: Block): MenuItem => ({
    label: t(`rich.blocks.${block}`),
    run: () => setBlock(editor, block),
  })
  const style = STYLES.find((block) => block !== "text" && on.includes(block)) ?? "text"
  const canEdit = editor.isEditable
  return (
    <div
      className={RICH_BAR}
      role="toolbar"
      aria-label={t("rich.tools")}
      data-align-controls=""
      onMouseDown={(e) => e.preventDefault()}
    >
      {canEdit && (
        <>
          <span className={RICH_BAR_GROUP}>
            <Button
              variant="pill"
              className="h-7 px-1 touch:min-h-10"
              aria-haspopup="menu"
              title={t("rich.turnInto")}
              onClick={(e) =>
                below(
                  e,
                  STYLES.filter((block) => !off.includes(block)).map((block) => ({
                    ...blockItem(block),
                    checked: block === style,
                  })),
                )
              }
            >
              {t(`rich.blocks.${style}`)}
              <Icon name="chevron-down" size="xs" />
            </Button>
          </span>
          <span className={RICH_BAR_GROUP}>
            {MARKS.map(([mark, icon, label]) => (
              <Tool
                key={mark}
                icon={icon}
                label={t(label)}
                on={on.includes(`mark:${mark}`)}
                off={off.includes("marks")}
                onClick={() => void editor.chain().focus().toggleMark(mark).run()}
              />
            ))}
            <Tool
              icon="link"
              label={t("rich.link")}
              on={on.includes("mark:link")}
              off={off.includes("marks")}
              onClick={(e) =>
                on.includes("mark:link") ? linkMenu(editor, e.currentTarget, props.openPath) : editLink(editor)
              }
            />
          </span>
          <span className={RICH_BAR_GROUP}>
            {LISTS.map(([block, icon]) => (
              <Tool
                key={block}
                icon={icon}
                label={t(`rich.blocks.${block}`)}
                on={on.includes(block)}
                off={off.includes(block)}
                onClick={() => setBlock(editor, block)}
              />
            ))}
            {on.includes("table") ? (
              <Tool icon="table" label={t("rich.table")} on onClick={(e) => below(e, tableItems(editor))} />
            ) : (
              <Tool
                icon="add"
                label={t("rich.insert")}
                onClick={(e) => below(e, INSERTS.filter((block) => !off.includes(block)).map(blockItem))}
              />
            )}
          </span>
          <span className={RICH_BAR_GROUP}>
            <Tool
              icon="undo"
              label={t("rich.undo")}
              off={off.includes("undo")}
              onClick={() => void editor.chain().focus().undo().run()}
            />
            <Tool
              icon="forward"
              label={t("rich.redo")}
              off={off.includes("redo")}
              onClick={() => void editor.chain().focus().redo().run()}
            />
          </span>
        </>
      )}
      <span className={RICH_BAR_END}>
        <Outline editor={editor} className={iconButton({ small: true })} />
        <Tool icon="search" label={t("rich.find")} onClick={props.onFind} />
      </span>
    </div>
  )
}
