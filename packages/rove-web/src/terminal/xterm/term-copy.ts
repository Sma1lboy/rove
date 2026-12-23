import { osc52Text } from "@sma1lboy/rove-core/lib/pure/osc52.ts"
import type { Terminal } from "@xterm/xterm"
import type { createTyping } from "../composer/term-typing.ts"
import { SHIFT_ENTER, ctrlChord, isBrowserReservedKey, isCopyChord, isShiftEnter, macDeleteKey } from "../term-keys.ts"

const RELEASE_COPY_MS = 500

export function createCopyHold(copy: (text: string) => void, now: () => number = () => performance.now()) {
  let held = ""
  let releasedAt = Number.NEGATIVE_INFINITY
  return {
    key(): void {
      releasedAt = Number.NEGATIVE_INFINITY
    },
    press(): void {
      held = ""
    },
    release(): void {
      releasedAt = now()
    },
    osc52(text: string): void {
      if (now() - releasedAt < RELEASE_COPY_MS) held = text
      else copy(text)
    },
    text: (): string => held,
  }
}

export function attachCopy(
  term: Terminal,
  el: HTMLElement,
  typing: ReturnType<typeof createTyping>,
  copyText: (text: string) => Promise<boolean>,
  pasteImage: () => Promise<void>,
  replaying: () => boolean,
): () => void {
  const hold = createCopyHold((text) => void copyText(text))
  term.attachCustomKeyEventHandler((e) => {
    if (e.type === "keydown") hold.key()
    if (isShiftEnter(e)) {
      e.preventDefault()
      if (e.type === "keydown") typing.input(SHIFT_ENTER)
      return false
    }
    const del = macDeleteKey(e)
    if (del) {
      e.preventDefault()
      if (e.type === "keydown") typing.input(ctrlChord(del.key))
      return false
    }
    const ctrlV =
      e.type === "keydown" && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "v"
    if (ctrlV && /Mac|iPhone|iPad/.test(navigator.platform)) {
      void pasteImage()
      return false
    }
    const chord = isCopyChord(e)
    if (chord) {
      if (chord === "copy" && e.ctrlKey) e.preventDefault()
      const text = term.getSelection() || (chord === "copy" ? hold.text() : "")
      if (text.trim().length === 0) return chord === "interrupt-or-copy"
      void copyText(text)
      term.clearSelection()
      return false
    }
    return !isBrowserReservedKey(e)
  })

  const onDown = (e: MouseEvent) => e.button === 0 && hold.press()
  const onUp = (e: MouseEvent) => e.button === 0 && hold.release()
  el.addEventListener("mousedown", onDown)
  document.addEventListener("mouseup", onUp)
  const osc52 = term.parser.registerOscHandler(52, (data) => {
    const text = osc52Text(data)
    if (text && !replaying()) hold.osc52(text)
    return true
  })
  return () => {
    el.removeEventListener("mousedown", onDown)
    document.removeEventListener("mouseup", onUp)
    osc52.dispose()
  }
}
