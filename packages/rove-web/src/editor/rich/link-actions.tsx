import type { Editor } from "@tiptap/core"
import { t } from "../../i18n/index.ts"
import { openActiveBrowser } from "../../panels/panel-state.ts"
import { isLocalBrowserHref } from "../../transcript/markdown/markdown-body.tsx"
import { type MenuItem, dialog, menu } from "../../ui.ts"
import { TextDialog } from "../../ui/controls/dialogs.tsx"
import { type OpenPath, linkedPath, safeHref } from "./links.ts"
import { scrollToPos } from "./plugins/offscreen.ts"

const SITE = /^(?:www\.|[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|dev|ai|app|run|me|co|cn|edu|gov)(?:[/:?#]|$))/i
const MAIL = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/

export function hrefFrom(typed: string): string | null {
  const text = typed.trim()
  const full = SITE.test(text) ? `https://${text}` : MAIL.test(text) ? `mailto:${text}` : text
  return safeHref(full)
}

const slug = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-")

function toHeading(editor: Editor, name: string): void {
  let at: number | undefined
  editor.state.doc.descendants((node, pos) => {
    if (at === undefined && node.type.name === "heading" && slug(node.textContent) === name) at = pos
    return at === undefined && !node.isTextblock
  })
  if (at !== undefined) scrollToPos(editor.view, at + 1, "start")
}

const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

export function linkOpener(editor: Editor, href: string, openPath: OpenPath | null): (() => void) | null {
  const path = linkedPath(href.trim())
  if (path !== null) return (path && openPath?.(path)) || null
  const safe = safeHref(href)
  if (!safe) return null
  if (safe.startsWith("#")) return () => toHeading(editor, decoded(safe.slice(1)))
  if (!/^[a-z][a-z0-9+.-]*:/i.test(safe)) return null
  return () => {
    if (!isLocalBrowserHref(safe) || !openActiveBrowser(safe)) window.open(safe, "_blank", "noopener,noreferrer")
  }
}

export function editLink(editor: Editor): void {
  const { href } = editor.getAttributes("link") as { href?: string }
  dialog.set(
    <TextDialog
      title={t("rich.linkTitle")}
      initial={href ?? ""}
      submitLabel={t("rich.linkSave")}
      onSubmit={async (typed) => {
        const next = hrefFrom(typed)
        if (!next) throw new Error(t("rich.linkBad"))
        const chain = editor.chain().focus().extendMarkRange("link")
        if (editor.state.selection.empty && !href)
          chain.insertContent({ type: "text", text: typed, marks: [{ type: "link", attrs: { href: next } }] }).run()
        else chain.setMark("link", { href: next }).run()
      }}
    />,
  )
}

export function linkMenu(editor: Editor, target: HTMLElement, openPath: OpenPath | null): void {
  const { href = "" } = editor.getAttributes("link") as { href?: string }
  const open = linkOpener(editor, href, openPath)
  const box = target.getBoundingClientRect()
  const items: MenuItem[] = [
    ...(open ? [{ label: t("rich.linkOpen"), run: open }] : []),
    { label: t("rich.linkEdit"), run: () => editLink(editor) },
    { label: t("rich.linkRemove"), run: () => void editor.chain().focus().extendMarkRange("link").unsetLink().run() },
  ]
  menu.set({ x: box.left, y: box.bottom + 4, target, items })
}
