import type { Terminal } from "@xterm/xterm"

const DEL = "\x7f"
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })

const EDIT = /^(?:insertText|insertReplacementText|insertTranscription|delete\w+|history(?:Undo|Redo))$/

export function editBytes(before: string, after: string): string {
  const old = Array.from(segmenter.segment(before), (part) => part.segment)
  const next = Array.from(segmenter.segment(after), (part) => part.segment)
  let kept = 0
  while (kept < old.length && kept < next.length && old[kept] === next[kept]) kept++
  const floor = old.map((c) => /[\r\n]/.test(c)).lastIndexOf(true) + 1
  return DEL.repeat(old.length - Math.max(kept, floor)) + next.slice(kept).join("")
}

const PASTED_RUN_MAX = 500

export function pasteStaysEditable(text: string): boolean {
  return text.length > 0 && text.length <= PASTED_RUN_MAX && !/[\r\n]/.test(text)
}

export function inputFix(type: string, data: string | null, before: string, after: string): string | null {
  if (!EDIT.test(type)) return null
  if (type === "insertText" && data && after === before + data) return null
  return editBytes(before, after)
}

export function compositionFix(before: string, start: number, after: string): string {
  return editBytes(before + after.substring(start), after)
}

export function attachDictationGuard(
  term: Pick<Terminal, "textarea" | "element" | "onData">,
  send: (data: string) => void,
  onKey: (listener: () => void) => { dispose(): void } = (listener) => (term as Terminal).onKey(listener),
): () => void {
  const area = term.textarea
  const host = term.element
  if (!area || !host) return () => {}

  let known = ""
  let before = ""
  let composing = false
  let composeBefore = ""
  let composeStart = 0
  let imeKeyDown = false

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.keyCode === 229 || e.key === "Process" || e.key === "Unidentified") imeKeyDown = true
  }
  const onKeyUp = () => {
    imeKeyDown = false
  }
  const onBeforeInput = () => {
    before = area.value === known ? known : ""
  }
  const onInput = (e: Event) => {
    const ev = e as InputEvent
    if (ev.target !== area) return
    if (ev.inputType === "insertFromPaste") {
      if (!pasteStaysEditable(area.value)) area.value = ""
    } else if (imeKeyDown && !composing && !ev.isComposing && ev.inputType === "insertText" && ev.data) {
      const data = ev.data
      let seen = false
      const watch = term.onData((sent) => {
        seen ||= sent.includes(data)
      })
      setTimeout(() => {
        watch.dispose()
        if (!seen) send(data)
      }, 0)
    } else if (!ev.isComposing && !imeKeyDown) {
      const bytes = inputFix(ev.inputType, ev.data, before, area.value)
      if (bytes !== null) {
        ev.stopImmediatePropagation()
        if (bytes) send(bytes)
      }
    }
    known = before = area.value
  }
  const onCompositionStart = () => {
    composing = true
    composeBefore = area.value === known ? known : ""
    composeStart = area.value.length
  }
  const onCompositionEnd = () => {
    composing = false
    const [was, start] = [composeBefore, composeStart]
    setTimeout(() => {
      const bytes = composing ? "" : compositionFix(was, start, area.value)
      if (bytes) send(bytes)
      known = before = area.value
    }, 0)
  }
  const onPaste = () => {
    const { selectionStart: from, selectionEnd: to, value } = area
    if (from === to || composing || value !== known) return
    const bytes = editBytes(value, value.slice(0, from) + value.slice(to))
    if (bytes) send(bytes)
  }
  const endRun = () => {
    if (!composing && area.value) area.value = ""
    known = before = area.value
    imeKeyDown = false
  }

  host.addEventListener("keydown", onKeyDown, true)
  host.addEventListener("keyup", onKeyUp, true)
  host.addEventListener("beforeinput", onBeforeInput, true)
  host.addEventListener("input", onInput, true)
  host.addEventListener("compositionstart", onCompositionStart, true)
  host.addEventListener("compositionend", onCompositionEnd)
  host.addEventListener("paste", onPaste, true)
  area.addEventListener("blur", endRun)
  const typed = onKey(endRun)
  return () => {
    host.removeEventListener("keydown", onKeyDown, true)
    host.removeEventListener("keyup", onKeyUp, true)
    host.removeEventListener("beforeinput", onBeforeInput, true)
    host.removeEventListener("input", onInput, true)
    host.removeEventListener("compositionstart", onCompositionStart, true)
    host.removeEventListener("compositionend", onCompositionEnd)
    host.removeEventListener("paste", onPaste, true)
    area.removeEventListener("blur", endRun)
    typed.dispose()
  }
}
