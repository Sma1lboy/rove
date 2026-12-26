import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon, type IconName } from "@sma1lboy/rove-ui/icon.tsx"
import type { Editor } from "@tiptap/core"
import type { MouseEvent } from "react"
import { t } from "../../../i18n/index.ts"
import { type MenuItem, dialog } from "../../../ui.ts"
import { TextDialog } from "../../../ui/controls/dialogs.tsx"
import { DocGroup, DocTool, openBelow } from "../../../ui/controls/doc-bar.tsx"
import { DOC_ROOMY } from "../../../ui/controls/doc-paper.ts"
import { RICH_BAR, RICH_BAR_WORD, RICH_BAR_WORDS, RICH_TOOL_PHONE } from "../../../ui/controls/rich-text.ts"
import { type Block, setBlock } from "../blocks.ts"
import { editLink, linkMenu } from "../link-actions.tsx"
import { type OpenPath, safeHref, safeImage } from "../links.ts"
import { alignColumn } from "../plugins/tables.ts"
import { type Held, MARKS, useHeld } from "./held.ts"
import { goToHeading, headings } from "./outline.tsx"
import { typeOf } from "./selection-bar.tsx"

const STYLES = ["text", "h1", "h2", "h3", "bullets", "numbers", "tasks", "quote", "code"] as const
const PHONE_STYLES = ["text", "h1", "h2", "h3", "quote", "code"] as const
const INSERTS = ["table", "code", "quote", "rule"] as const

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

function addPicture(editor: Editor): void {
  dialog.set(
    <TextDialog
      title={t("rich.pictureTitle")}
      submitLabel={t("rich.pictureAdd")}
      onSubmit={async (typed) => {
        const src = typed.trim()
        if (!(safeHref(src) ?? safeImage(src))) throw new Error(t("rich.pictureBad"))
        editor.chain().focus().insertContent({ type: "picture", attrs: { src } }).run()
      }}
    />,
  )
}

const styleItems = (editor: Editor, { on, off }: Held, blocks: readonly Block[]): MenuItem[] => {
  const now = typeOf(on)
  return blocks
    .filter((block) => !off.includes(block))
    .map((block) => ({
      label: t(`rich.blocks.${block}`),
      checked: block === now,
      run: () => block !== now && setBlock(editor, block),
    }))
}

const insertItems = (editor: Editor, { off }: Held): MenuItem[] => [
  ...(off.includes("marks") ? [] : [{ label: t("rich.picture"), run: () => addPicture(editor) }]),
  ...INSERTS.filter((block) => !off.includes(block)).map((block) => ({
    label: t(`rich.blocks.${block}`),
    run: () => setBlock(editor, block),
  })),
]

export function findItems(editor: Editor, onFind: () => void): MenuItem[] {
  const rows = headings(editor)
  const typing = editor.view.hasFocus()
  const top = Math.min(...rows.map((row) => row.level))
  return [
    {
      label: t("rich.outline"),
      section: "find",
      ...(rows.length
        ? {
            children: rows.map((row) => ({
              label: `${"\u2003".repeat(row.level - top)}${row.text}`,
              run: () => void requestAnimationFrame(() => goToHeading(editor, row, typing)),
            })),
          }
        : { unavailable: t("rich.noHeadings") }),
    },
    { label: t("rich.find"), section: "find", run: onFind },
  ]
}

export function pageItems(editor: Editor, onFind: () => void): MenuItem[] {
  const { undo, redo } = editor.can()
  return [
    ...(undo()
      ? [{ label: t("rich.undo"), section: "undo", run: () => void editor.chain().focus().undo().run() }]
      : []),
    ...(redo()
      ? [{ label: t("rich.redo"), section: "undo", run: () => void editor.chain().focus().redo().run() }]
      : []),
    ...findItems(editor, onFind),
  ]
}

export function TopTools({ editor, openPath }: { editor: Editor; openPath: OpenPath | null }) {
  const held = useHeld(editor)
  const linked = held.on.includes("mark:link")
  const linkItem = (target: HTMLElement): MenuItem => ({
    label: t("rich.link"),
    checked: linked,
    run: () => (linked ? linkMenu(editor, target, openPath) : editLink(editor)),
  })
  const inTable = held.on.includes("table")
  return (
    <DocGroup label={t("rich.tools")}>
      <DocTool
        icon="text-serif"
        menu
        label={t("rich.turnInto")}
        disabled={inTable || held.off.includes("text")}
        onClick={(e) => openBelow(e, styleItems(editor, held, STYLES))}
      />
      <span className={DOC_ROOMY}>
        <DocTool
          icon="photo"
          label={t("rich.picture")}
          disabled={held.off.includes("marks")}
          onClick={() => addPicture(editor)}
        />
      </span>
      <span className={inTable ? "contents" : DOC_ROOMY}>
        <DocTool
          icon="table-header"
          menu={inTable}
          label={t(inTable ? "rich.table" : "rich.blocks.table")}
          on={inTable || undefined}
          disabled={!inTable && held.off.includes("table")}
          onClick={(e) => (inTable ? openBelow(e, tableItems(editor)) : setBlock(editor, "table"))}
        />
      </span>
      <DocTool
        icon="square-plus"
        menu
        label={t("rich.insert")}
        onClick={(e) =>
          openBelow(e, [
            ...(held.off.includes("marks") ? [] : [linkItem(e.currentTarget)]),
            ...insertItems(editor, held),
          ])
        }
      />
    </DocGroup>
  )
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
      className={RICH_TOOL_PHONE}
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.on}
      disabled={props.off}
      onClick={props.onClick}
    >
      <Icon name={props.icon} size="lg" />
    </Button>
  )
}

export function PhoneBar(props: {
  editor: Editor
  onFind: () => void
  openPath: OpenPath | null
  onNote?: () => void
  onQuote?: () => void
}) {
  const { editor, onNote, onQuote } = props
  const held = useHeld(editor)
  const { on, off, words } = held
  const style = PHONE_STYLES.find((block) => block !== "text" && on.includes(block)) ?? "text"
  const link = (target: HTMLElement) =>
    on.includes("mark:link") ? linkMenu(editor, target, props.openPath) : editLink(editor)
  const folded = (target: HTMLElement): MenuItem[] => [
    ...(off.includes("marks")
      ? []
      : [
          ...MARKS.filter(([mark]) => mark !== "bold" && !(words && mark === "italic")).map(([mark, , label]) => ({
            label: t(label),
            section: "marks",
            checked: on.includes(`mark:${mark}`),
            run: () => void editor.chain().focus().toggleMark(mark).run(),
          })),
          ...(words
            ? []
            : [
                { label: t("rich.link"), section: "marks", checked: on.includes("mark:link"), run: () => link(target) },
              ]),
        ]),
    ...(["numbers", "tasks"] as const)
      .filter((block) => !off.includes(block))
      .map((block) => ({
        label: t(`rich.blocks.${block}`),
        section: "lists",
        checked: on.includes(block),
        run: () => setBlock(editor, block),
      })),
    ...(words ? pageItems(editor, props.onFind) : findItems(editor, props.onFind)),
  ]
  if (!editor.isEditable) return null
  return (
    <div
      className={RICH_BAR}
      role="toolbar"
      aria-label={t("rich.tools")}
      data-align-controls=""
      data-selection-bar={words ? "" : undefined}
      onMouseDown={(e) => e.preventDefault()}
    >
      <Button
        variant="pill"
        hit="none"
        className="h-11 px-1"
        aria-haspopup="menu"
        aria-label={t(`rich.blocks.${style}`)}
        title={t("rich.turnInto")}
        onClick={(e) => openBelow(e, styleItems(editor, held, PHONE_STYLES))}
      >
        <span className="truncate">{t(`rich.short.${style}`)}</span>
        <Icon name="chevron-down" size="xs" />
      </Button>
      <Tool
        icon="bold"
        label={t("rich.bold")}
        on={on.includes("mark:bold")}
        off={off.includes("marks")}
        onClick={() => void editor.chain().focus().toggleBold().run()}
      />
      {words ? (
        <span key="words" className={RICH_BAR_WORDS}>
          <Tool
            icon="italic"
            label={t("rich.italic")}
            on={on.includes("mark:italic")}
            off={off.includes("marks")}
            onClick={() => void editor.chain().focus().toggleItalic().run()}
          />
          <Tool
            icon="link"
            label={t("rich.link")}
            on={on.includes("mark:link")}
            off={off.includes("marks")}
            onClick={(e) => link(e.currentTarget)}
          />
          {onNote && (
            <Button
              variant="pill"
              hit="none"
              className="h-11 min-w-9 px-1.5"
              aria-label={t("docNotes.actionTitle")}
              onClick={onNote}
            >
              <Icon name="message-plus" size="lg" />
              <span className={RICH_BAR_WORD}>{t("rich.comment")}</span>
            </Button>
          )}
          {onQuote && <Tool icon="send" label={t("quote.action")} onClick={onQuote} />}
        </span>
      ) : (
        <span key="typing" className={RICH_BAR_WORDS}>
          <Tool
            icon="list"
            label={t("rich.blocks.bullets")}
            on={on.includes("bullets")}
            off={off.includes("bullets")}
            onClick={() => setBlock(editor, "bullets")}
          />
          {on.includes("table") ? (
            <Tool icon="table" label={t("rich.table")} on onClick={(e) => openBelow(e, tableItems(editor))} />
          ) : (
            <Tool icon="add" label={t("rich.insert")} onClick={(e) => openBelow(e, insertItems(editor, held))} />
          )}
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
      )}
      <Tool icon="more" label={t("menu.more")} onClick={(e) => openBelow(e, folded(e.currentTarget))} />
    </div>
  )
}
