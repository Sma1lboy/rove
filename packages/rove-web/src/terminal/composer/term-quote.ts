import { t } from "../../i18n/index.ts"
import { toast } from "../../ui.ts"
import type { TermHandle } from "../term-contract.ts"
import { appendQuote, draftKey } from "./term-drafts.ts"

export function fenceQuote(selection: string): string | null {
  const lines = selection.split("\n").map((line) => line.trimEnd())
  while (lines[0] === "") lines.shift()
  while (lines.at(-1) === "") lines.pop()
  if (lines.length === 0) return null
  const longest = Math.max(0, ...Array.from(lines.join("\n").matchAll(/`+/g), (m) => m[0].length))
  const fence = "`".repeat(Math.max(3, longest + 1))
  return `${fence}\n${lines.join("\n")}\n${fence}\n`
}

function visibleComposer(key: string): HTMLFormElement | null {
  const form = document.querySelector<HTMLFormElement>(`[data-composer="${CSS.escape(key)}"]`)
  return form && form.offsetParent !== null ? form : null
}

export function quoteSelection(handle: TermHandle, taskId: string, tabId: string, atMenu: boolean): boolean {
  const quote = fenceQuote(handle.term.getSelection())
  if (quote === null) return false
  const key = draftKey(taskId, tabId)
  const composer = visibleComposer(key)
  if (composer) {
    appendQuote(key, quote)
    handle.term.clearSelection()
    const field = composer.querySelector("textarea")
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
    return true
  }
  if (atMenu) {
    toast(t("quote.atMenu"), "error")
    return false
  }
  if (!handle.term.modes.bracketedPasteMode) {
    toast(t("quote.notReady"), "error")
    return false
  }
  handle.term.paste(quote)
  handle.term.clearSelection()
  handle.term.focus()
  return true
}
