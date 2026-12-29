import type { Pasted } from "rove-bridge/protocol"
import { type BridgeClient, BridgeRequestError } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import type { TermHandle } from "../term-contract.ts"
import { keepText } from "./kept-text.tsx"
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

export interface Pane {
  readonly taskId: string
  readonly tabId: string
  readonly leafId?: string
}

export async function pasteToAgent(client: BridgeClient, pane: Pane, text: string, atMenu: boolean): Promise<boolean> {
  let why = t(atMenu ? "quote.atMenu" : "quote.notReady")
  if (!atMenu)
    try {
      /* act-ok: 3 quote menu waits for paste */
      const reply = await client.request<Pasted>("term.paste", { ...pane, text })
      if (reply.pasted) return true
      if (reply.reason === "no-agent") why = t("quote.noAgent")
    } catch (err) {
      const old = err instanceof BridgeRequestError && err.code === "UNKNOWN_OP"
      why = old ? t("layout.composerOldBridge") : err instanceof Error ? err.message : String(err)
    }
  await keepText(text, why)
  return false
}

export async function quoteSelection(
  client: BridgeClient,
  handle: TermHandle,
  pane: Pane,
  atMenu: boolean,
): Promise<void> {
  const quote = fenceQuote(handle.term.getSelection())
  if (quote === null) return
  const key = draftKey(pane.taskId, pane.tabId)
  const composer = visibleComposer(key)
  if (composer) {
    appendQuote(key, quote)
    handle.term.clearSelection()
    const field = composer.querySelector("textarea")
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
    return
  }
  if (!(await pasteToAgent(client, pane, quote, atMenu))) return
  handle.scrollToBottom()
  handle.term.clearSelection()
  handle.term.focus()
}
