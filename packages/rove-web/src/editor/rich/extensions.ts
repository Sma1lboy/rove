import { Extension, type Extensions, InputRule } from "@tiptap/core"
import { Placeholder } from "@tiptap/extension-placeholder"
import { t } from "../../i18n/index.ts"
import { deleteAcross, toggleTasks } from "./blocks.ts"
import { codeView, itemView, sourceView } from "./node-views.ts"
import { clipboardPlugin } from "./plugins/clipboard.ts"
import { colourPlugin } from "./plugins/colour.ts"
import { findPlugin } from "./plugins/find.ts"
import { beforeUpdate, offscreenPlugin } from "./plugins/offscreen.ts"
import { passagesPlugin } from "./plugins/passages.ts"
import { type SlashKeys, slashPlugin } from "./plugins/slash.ts"
import { cellBelow, tidyTables } from "./plugins/tables.ts"
import { schemaExtensions } from "./schema.ts"

export interface Hooks {
  save(): void
  find(): void
  slashKeys(): SlashKeys | null
}

const VIEWS = { listItem: itemView, codeBlock: codeView, sourceBlock: sourceView }

const behaviour = (hooks: Hooks) =>
  Extension.create({
    name: "richBehaviour",
    priority: 1000,
    addKeyboardShortcuts() {
      const { editor } = this
      return {
        "Mod-s": () => {
          hooks.save()
          return true
        },
        "Mod-f": () => {
          hooks.find()
          return true
        },
        Enter: () => {
          deleteAcross(editor)
          if (cellBelow(editor)) return true
          if (!editor.isActive("listItem") || !editor.isActive("paragraph")) return false
          const { checked } = editor.getAttributes("listItem")
          return typeof checked === "boolean" && editor.commands.splitListItem("listItem", { checked: false })
        },
        "Mod-Enter": () => editor.isActive("codeBlock") && editor.commands.exitCode(),
      }
    },
    addInputRules() {
      const { editor } = this
      return [
        new InputRule({
          find: /^\[([ xX]?)\]\s$/,
          handler: ({ range, match, chain, state }) => {
            const $at = state.doc.resolve(range.from)
            if ($at.parent.type.name !== "paragraph" || editor.isActive("table")) return null
            chain().deleteRange(range).run()
            queueMicrotask(() => {
              toggleTasks(editor)
              if (/x/i.test(match[1] ?? "")) editor.commands.updateAttributes("listItem", { checked: true })
            })
          },
        }),
      ]
    },
    onBeforeCreate() {
      this.editor.on("beforeTransaction", ({ editor, nextState }) => beforeUpdate(editor.view, nextState))
    },
    addProseMirrorPlugins() {
      return [
        slashPlugin(hooks.slashKeys),
        clipboardPlugin(this.editor.schema),
        colourPlugin(),
        findPlugin(),
        passagesPlugin(),
        tidyTables(),
        offscreenPlugin(),
      ]
    },
  })

export const richExtensions = (hooks: Hooks): Extensions => [
  behaviour(hooks),
  ...schemaExtensions(VIEWS),
  Placeholder.configure({ placeholder: () => t("rich.placeholder"), includeChildren: false }),
]
