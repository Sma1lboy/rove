import { useEffect } from "react"
import { covered, focusIsLoose, onceUncovered } from "../lib/focus-trap.ts"
import { shownTerminalInput } from "../shell/pane-focus.ts"
import { termFor } from "../terminal/term-control.ts"
import { TERMINAL } from "../terminal/xterm/term-focus.ts"
import { dialog, menu, newSession, page } from "../ui.ts"
import { isTouch } from "./key-hints.ts"

export type FocusOwner = "none" | "loose" | "terminal" | "field" | "pane"

export interface FocusProbe {
  readonly tagName: string
  readonly isContentEditable: boolean
  closest(selector: string): unknown
}

const FIELDS: Record<string, true> = { INPUT: true, TEXTAREA: true, SELECT: true }
const PANES = ".rail, .side-panel, dialog, [role=dialog], [role=menu], [role=listbox]"

export function focusOwner(el: FocusProbe | null): FocusOwner {
  if (!el || el.tagName === "BODY" || el.tagName === "HTML") return "none"
  if (el.closest(TERMINAL)) return "terminal"
  if (FIELDS[el.tagName] === true || el.isContentEditable) return "field"
  return el.closest(PANES) ? "pane" : "loose"
}

export interface EscapePress {
  readonly key: string
  readonly keyCode?: number
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
  readonly isComposing: boolean
  readonly defaultPrevented: boolean
  readonly repeat?: boolean
}

export const plainEscape = (press: EscapePress): boolean =>
  press.key === "Escape" &&
  !press.defaultPrevented &&
  !press.isComposing &&
  press.keyCode !== 229 &&
  !press.repeat &&
  !(press.ctrlKey || press.metaKey || press.altKey || press.shiftKey)

export interface EscapeScene {
  readonly overlay: boolean
  readonly terminal: boolean
}

export function escapeGoesToTerminal(press: EscapePress, owner: FocusOwner, scene: EscapeScene): boolean {
  if (press.key !== "Escape" || press.defaultPrevented || press.isComposing || press.keyCode === 229) return false
  if (press.ctrlKey || press.metaKey || press.altKey || press.shiftKey) return false
  if (scene.overlay || !scene.terminal) return false
  return owner === "none" || owner === "loose"
}

export function escapeInterruptsChat(
  press: EscapePress,
  owner: FocusOwner,
  scene: { readonly overlay: boolean; readonly chat: boolean },
): boolean {
  if (!plainEscape(press)) return false
  if (scene.overlay || !scene.chat) return false
  return owner === "none" || owner === "loose"
}

let chatInterruptHandler: (() => boolean) | null = null

export function registerChatInterrupt(handler: () => boolean): () => void {
  chatInterruptHandler = handler
  return () => {
    if (chatInterruptHandler === handler) chatInterruptHandler = null
  }
}

export const overlayOpen = (): boolean =>
  dialog.get() !== null || menu.get() !== null || page.get() !== null || newSession.get() !== null

export function composerTakesFocus(owner: FocusOwner, scene: { overlay: boolean; touch: boolean }): boolean {
  return !scene.overlay && !scene.touch && owner !== "field" && owner !== "terminal"
}

const typedIn = (el: Element | null): boolean =>
  el?.tagName === "IFRAME" || focusOwner(el as HTMLElement | null) === "field"

const READ_TEXT = ":is([data-quote-to], .side-panel):active"

export function selectingText(doc: Document = document): boolean {
  if (doc.querySelector(READ_TEXT)) return true
  const sel = doc.getSelection()
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return false
  if (sel.anchorNode?.parentElement?.closest("[inert], .is-leaving")) return false
  return sel.getRangeAt(0).getClientRects().length > 0
}

const phoneUntouched = (): boolean => isTouch() && navigator.userActivation?.hasBeenActive === false

export function terminalMayFocus(
  el: Element | null = document.activeElement,
  selecting: () => boolean = selectingText,
): boolean {
  if (phoneUntouched()) return false
  if (typedIn(el) || el?.closest(".side-panel :focus-visible")) return el?.getClientRects().length === 0
  return !selecting()
}

let holder: string | null = null

export function giveTerminalFocus(stream: string, fresh: boolean, focus: () => void): (() => void) | undefined {
  const again = holder === stream
  holder = stream
  if (phoneUntouched()) return
  if (covered()) return onceUncovered(() => (again ? focusIsLoose() : terminalMayFocus()) && focus())
  if (!fresh || terminalMayFocus()) focus()
}

export function leaveField(): void {
  const el = typeof document === "undefined" ? null : document.activeElement
  if (typedIn(el)) (el as HTMLElement).blur()
  if (el) document.getSelection()?.removeAllRanges()
}

type CaretField = Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd" | "focus" | "setSelectionRange">

export function focusAfterText(field: CaretField): void {
  field.focus({ preventScroll: true })
  if (field.selectionStart === 0 && field.selectionEnd === 0)
    field.setSelectionRange(field.value.length, field.value.length)
}

export function typingGoesToComposer(press: EscapePress, owner: FocusOwner, overlay: boolean): boolean {
  if (press.defaultPrevented || press.isComposing || press.ctrlKey || press.metaKey || press.altKey) return false
  return [...press.key].length === 1 && press.key !== " " && owner === "none" && !overlay
}

export function useEscapeInterrupt(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      const input = shownTerminalInput()
      const el = document.activeElement
      const owner = focusOwner(el instanceof HTMLElement ? el : null)
      const overlay = overlayOpen()
      if (input !== null) {
        if (!escapeGoesToTerminal(e, owner, { overlay, terminal: true })) return
        const stream = input.closest<HTMLElement>("[data-stream]")?.dataset.stream
        const control = stream ? termFor(stream) : undefined
        if (!control) return
        e.preventDefault()
        input.focus()
        control.input("\x1b")
        return
      }
      if (!chatInterruptHandler) return
      const popup = document.querySelector('[role="menu"],[role="listbox"],dialog[open]') !== null
      if (!escapeInterruptsChat(e, owner, { overlay: overlay || popup, chat: true })) return
      if (chatInterruptHandler()) e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
}
