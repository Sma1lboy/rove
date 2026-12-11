import type { GhosttyTerminal } from "./ghostty/terminal.ts"
import { createCopyHold } from "./term-copy.ts"
import { KILL_LINE, SHIFT_ENTER, isCopyChord, isKillLineChord, isShiftEnter } from "./term-keys.ts"

const utf8 = new TextDecoder()

export interface GhosttyCopyOpts {
  readonly el: HTMLElement
  readonly gterm: GhosttyTerminal
  readonly getSelection: () => string
  readonly clearSelection: () => void
  readonly sendInput: (data: string) => void
  readonly copyText: (text: string) => Promise<boolean>
  readonly pasteImage: () => Promise<void>
  readonly replaying: () => boolean
}

export function attachGhosttyCopy(o: GhosttyCopyOpts): () => void {
  const hold = createCopyHold((text) => void o.copyText(text))

  const onKeyDown = (e: KeyboardEvent) => {
    hold.key()
    if (isShiftEnter(e) || isKillLineChord(e)) {
      e.preventDefault()
      e.stopImmediatePropagation()
      o.sendInput(isShiftEnter(e) ? SHIFT_ENTER : KILL_LINE)
      return
    }
    const ctrlV = e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "v"
    if (ctrlV && /Mac|iPhone|iPad/.test(navigator.platform)) {
      e.preventDefault()
      e.stopImmediatePropagation()
      void o.pasteImage()
      return
    }
    const chord = isCopyChord(e)
    if (!chord) return
    const text = o.getSelection() || (chord === "copy" ? hold.text() : "")
    if (text.trim().length === 0) {
      if (chord === "copy" && e.ctrlKey) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
      return
    }
    e.preventDefault()
    e.stopImmediatePropagation()
    void o.copyText(text)
    o.clearSelection()
  }

  const onDown = (e: MouseEvent) => {
    if (e.button === 0) hold.press()
  }
  const onUp = (e: MouseEvent) => {
    if (e.button === 0) hold.release()
  }

  o.el.addEventListener("keydown", onKeyDown, { capture: true })
  o.el.addEventListener("mousedown", onDown)
  document.addEventListener("mouseup", onUp)

  const offClipboard = o.gterm.on("clipboardWrite", (req) => {
    if (o.replaying()) return
    const plain = req.contents.find((c) => c.mime === "text/plain") ?? req.contents[0]
    if (!plain || plain.data.byteLength === 0) return
    const text = utf8.decode(plain.data)
    if (text) hold.osc52(text)
  })

  return () => {
    o.el.removeEventListener("keydown", onKeyDown, { capture: true })
    o.el.removeEventListener("mousedown", onDown)
    document.removeEventListener("mouseup", onUp)
    offClipboard.dispose()
  }
}
