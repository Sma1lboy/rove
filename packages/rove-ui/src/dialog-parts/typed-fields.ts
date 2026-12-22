import {
  type ClipboardEvent,
  type DragEvent,
  type FocusEvent,
  type FormEvent,
  type RefObject,
  useEffect,
  useRef,
} from "react"

type Field = HTMLInputElement | HTMLTextAreaElement

const isTyped = (el: EventTarget): el is Field =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && !el.readOnly && /^(text|url|email|tel|password|number)$/.test(el.type))

export const showField = ({ target }: { readonly target: EventTarget }): void => {
  if (!(target instanceof HTMLTextAreaElement)) return
  requestAnimationFrame(() => {
    if (target === document.activeElement) target.scrollIntoView({ block: "nearest" })
  })
}

export function useTypedFields(form: RefObject<HTMLElement | null>) {
  const before = useRef(new Map<Field, string>())
  const edited = useRef(new Set<Field>())
  const filled = useRef(false)
  const last = useRef<Field | null>(null)
  useEffect(() => {
    for (const field of form.current?.querySelectorAll("input, textarea") ?? [])
      if (isTyped(field) && !before.current.has(field)) before.current.set(field, field.value)
  }, [form])
  return {
    changed: () =>
      [...before.current].some(
        ([field, was]) => field.isConnected && (filled.current || edited.current.has(field)) && field.value !== was,
      ),
    refocus: () => {
      const field = last.current
      if (!field?.isConnected) return
      const { selectionStart, selectionEnd } = field
      field.focus({ preventScroll: true })
      if (selectionStart !== null) field.setSelectionRange(selectionStart, selectionEnd)
    },
    watch: {
      onFocus: (e: FocusEvent) => {
        if (!isTyped(e.target)) return
        last.current = e.target
        if (!filled.current && !edited.current.has(e.target)) before.current.set(e.target, e.target.value)
      },
      onInput: (e: FormEvent) => {
        if (isTyped(e.target)) edited.current.add(e.target)
        else if (e.target instanceof HTMLInputElement && e.target.type === "file") filled.current = true
        showField(e)
      },
      onPaste: (e: ClipboardEvent) => {
        if (e.clipboardData.files.length > 0) filled.current = true
      },
      onDrop: (e: DragEvent) => {
        if (e.dataTransfer.files.length > 0) filled.current = true
      },
    },
  }
}
