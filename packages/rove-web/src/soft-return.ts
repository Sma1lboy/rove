import { type RefCallback, useCallback } from "react"

// WebKit can report 229 for both a candidate and Return. Only Return requests a line break.
export function listenForReturn(field: HTMLTextAreaElement): () => void {
  let shift = false
  let composing = false
  const key = (event: KeyboardEvent) => {
    shift = event.shiftKey
  }
  const start = () => {
    composing = true
  }
  const reset = () => {
    composing = false
    shift = false
  }
  const before = (event: InputEvent) => {
    if (event.inputType !== "insertLineBreak" && event.inputType !== "insertParagraph") return
    if (
      field.readOnly ||
      field.disabled ||
      shift ||
      composing ||
      event.isComposing ||
      !event.cancelable ||
      event.defaultPrevented
    )
      return
    if (!field.form) return
    event.preventDefault()
    field.form.requestSubmit()
  }
  const controller = new AbortController()
  const options = { signal: controller.signal }
  field.addEventListener("keydown", key, options)
  field.addEventListener("keyup", key, options)
  field.addEventListener("blur", reset, options)
  field.addEventListener("compositionstart", start, options)
  field.addEventListener("compositionend", reset, options)
  field.addEventListener("beforeinput", before, options)
  return () => controller.abort()
}

export function useReturnField(grow: RefCallback<HTMLTextAreaElement>): RefCallback<HTMLTextAreaElement> {
  return useCallback(
    (field) => {
      grow(field)
      if (!field) return
      const dispose = listenForReturn(field)
      return () => {
        dispose()
        grow(null)
      }
    },
    [grow],
  )
}
