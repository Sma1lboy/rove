import { bindLayer, keepFocus } from "@ui-sdk/core"
import {
  type ClipboardEvent,
  type DragEvent,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react"
import { createPortal, flushSync } from "react-dom"
import { Button, type ButtonTone } from "./button"
import { codeText } from "./code-text"
import {
  ACTIONS,
  CHOICES,
  CHOICE_GLYPH,
  CHOICE_TITLE,
  DIALOG_BODY,
  DIALOG_CLOSE,
  DIALOG_CLOSE_GLASS,
  DIALOG_GRAB,
  DIALOG_HEAD,
  DIALOG_TITLE,
  INPUT,
  OVERLAY,
  TEXTAREA,
  choiceRowClass,
  dialogClass,
} from "./dialog-recipes"
import { ErrorLine } from "./error-line"
import { Mark } from "./glyph"
import { useGrow } from "./grow"
import { reducedMotion } from "./motion"
import { usePhoneWide } from "./phone-wide"
import { usePullDown } from "./pull-down"

export interface DialogChrome {
  onClose: () => void
  closeLabel?: string
  closeButton?: ReactNode
  unsaved?: UnsavedWords
}

export interface UnsavedWords {
  readonly title: string
  readonly body: string
  readonly discard: string
  readonly keep: string
}

const chromeOf = ({ onClose, closeLabel, closeButton, unsaved }: DialogChrome): DialogChrome => ({
  onClose,
  closeLabel,
  closeButton,
  unsaved,
})

const NO_RESTORE = { current: false }

const sentence = (label: string): string => label.charAt(0).toUpperCase() + label.slice(1)

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function DialogClose({ label = "Close", onClick }: { label?: string; onClick: () => void }) {
  const narrow = usePhoneWide()
  return (
    <button
      type="button"
      className={narrow ? DIALOG_CLOSE_GLASS : DIALOG_CLOSE}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Mark is="close" />
    </button>
  )
}

type Field = HTMLInputElement | HTMLTextAreaElement

const isTyped = (el: EventTarget): el is Field =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLInputElement && !el.readOnly && /^(text|url|email|tel|password|number)$/.test(el.type))

const showField = ({ target }: { readonly target: EventTarget }): void => {
  if (!(target instanceof HTMLTextAreaElement)) return
  requestAnimationFrame(() => {
    if (target === document.activeElement) target.scrollIntoView({ block: "nearest" })
  })
}

const LEAVE_MS = 200

function leaveCopy(box: HTMLElement | null): void {
  const ghost = box?.firstElementChild?.cloneNode(true)
  if (!(ghost instanceof HTMLElement) || reducedMotion()) return
  ghost.classList.add("is-leaving")
  ghost.inert = true
  ghost.setAttribute("aria-hidden", "true")
  document.body.append(ghost)
  window.setTimeout(() => ghost.remove(), LEAVE_MS)
}

export const askingToDiscard = (): boolean => document.querySelector("[data-discard-ask]") !== null

export function useUnsaved({
  form,
  words,
  typed = false,
  closeLabel,
  onDiscard,
}: {
  form: RefObject<HTMLElement | null>
  words: UnsavedWords | undefined
  typed?: boolean
  closeLabel?: string
  onDiscard: () => void
}) {
  const before = useRef(new Map<Field, string>())
  const edited = useRef(new Set<Field>())
  const filled = useRef(false)
  const last = useRef<Field | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    for (const field of form.current?.querySelectorAll("input, textarea") ?? [])
      if (isTyped(field) && !before.current.has(field)) before.current.set(field, field.value)
  }, [form])
  const keep = () => {
    leaveCopy(box.current)
    flushSync(() => setAsking(false))
    const field = last.current
    if (!field?.isConnected) return
    const { selectionStart, selectionEnd } = field
    field.focus({ preventScroll: true })
    if (selectionStart !== null) field.setSelectionRange(selectionStart, selectionEnd)
  }
  return {
    asking,
    ask:
      asking &&
      words &&
      createPortal(
        <div ref={box} className="contents" data-discard-ask>
          <ConfirmDialog
            title={words.title}
            body={words.body}
            confirmLabel={words.discard}
            cancelLabel={words.keep}
            closeLabel={closeLabel}
            restoreFocus={NO_RESTORE}
            onClose={keep}
            onConfirm={async () => onDiscard()}
          />
        </div>,
        document.body,
      ),
    stays: () => {
      const changed = ([field, was]: [Field, string]) =>
        field.isConnected && (filled.current || edited.current.has(field)) && field.value !== was
      const unsaved = words !== undefined && (typed || [...before.current].some(changed))
      if (unsaved) setAsking(true)
      return unsaved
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

export function DialogShell(
  props: {
    title: string
    children: ReactNode
    typed?: boolean
    wide?: boolean
    restoreFocus?: { readonly current: boolean }
  } & DialogChrome,
) {
  const ref = useRef<HTMLDialogElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const close = props.onClose
  const onClose = useRef(close)
  onClose.current = close
  const restoreFocus = useRef(props.restoreFocus)
  restoreFocus.current = props.restoreFocus
  const [opener] = useState(() => (typeof document === "undefined" ? null : document.activeElement))
  const narrow = usePhoneWide()
  const { asking, ask, stays, watch } = useUnsaved({
    form: ref,
    words: props.unsaved,
    typed: props.typed,
    closeLabel: props.closeLabel,
    onDiscard: close,
  })
  const leave = () => stays() || onClose.current()
  const latestLeave = useRef(leave)
  latestLeave.current = leave
  const pull = usePullDown(close, undefined, stays)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new onClose is the trigger to pull focus back in, as before
  useEffect(() => {
    if (!asking && ref.current && !ref.current.contains(document.activeElement)) ref.current.focus()
  }, [close])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const unbind = bindLayer(el, {
      modal: true,
      contains: (node) => !overlay.current?.contains(node),
      onDismiss: () => latestLeave.current(),
    })
    return () => {
      unbind()
      if (restoreFocus.current?.current !== false && opener instanceof HTMLElement && !el.contains(opener))
        keepFocus(() => opener)
    }
  }, [opener])
  return (
    <div ref={overlay} className={OVERLAY}>
      <dialog
        ref={ref}
        tabIndex={-1}
        open
        className={`${dialogClass(props.wide)} ${DIALOG_GRAB} ${pull.className}`}
        style={pull.style}
        aria-label={props.title}
        {...(narrow ? pull.bind : {})}
      >
        <div className={DIALOG_HEAD}>
          <h1 className={DIALOG_TITLE}>{props.title}</h1>
          {props.closeButton ?? <DialogClose label={props.closeLabel} onClick={leave} />}
        </div>
        <div className="contents" {...watch} onTransitionEnd={showField}>
          {props.children}
        </div>
      </dialog>
      {ask}
    </div>
  )
}

function useSubmit(onClose: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      onClose()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, submit }
}

export function TextDialog(
  props: {
    title: string
    initial?: string
    submitLabel: string
    allowEmpty?: boolean
    multiline?: boolean
    cancelLabel?: string
    onSubmit: (value: string) => Promise<void>
  } & DialogChrome,
) {
  const [value, setValue] = useState(props.initial ?? "")
  const area = useRef<HTMLTextAreaElement>(null)
  const line = useRef<HTMLInputElement>(null)
  const grow = useGrow(value, area)
  const { busy, error, submit } = useSubmit(props.onClose)
  useEffect(() => (area.current ?? line.current)?.focus(), [])
  return (
    <DialogShell title={props.title} {...chromeOf(props)}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim() || props.allowEmpty) void submit(() => props.onSubmit(value.trim()))
        }}
      >
        {props.multiline ? (
          <textarea
            ref={grow}
            className={`${INPUT} ${TEXTAREA}`}
            aria-label={props.title}
            rows={4}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
            onFocus={(e) => e.currentTarget.setSelectionRange(value.length, value.length)}
          />
        ) : (
          <input
            ref={line}
            className={INPUT}
            aria-label={props.title}
            spellCheck={false}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
        <ErrorLine>{error}</ErrorLine>
        <DialogActions
          busy={busy}
          submitLabel={props.submitLabel}
          cancelLabel={props.cancelLabel}
          onCancel={props.onClose}
        />
      </form>
    </DialogShell>
  )
}

export function ConfirmDialog(
  props: {
    title: string
    body: string
    confirmLabel: string
    tone?: Extract<ButtonTone, "danger" | "primary">
    cancelLabel?: string
    restoreFocus?: { readonly current: boolean }
    onConfirm: () => Promise<void>
    secondary?: { readonly label: string; readonly onConfirm: () => Promise<void> }
    escalate?: {
      readonly when: (err: unknown) => boolean
      readonly label: string
      readonly run: (secondary: boolean) => Promise<void>
      readonly title?: string
      readonly body?: (err: unknown) => string
    }
  } & DialogChrome,
) {
  const { busy, error, setError, submit } = useSubmit(props.onClose)
  const [escalated, setEscalated] = useState(false)
  const [refusal, setRefusal] = useState<unknown>(null)
  const [viaSecondary, setViaSecondary] = useState(false)
  const confirm = useRef<HTMLButtonElement>(null)
  useEffect(() => confirm.current?.focus(), [])
  const go = (secondary: boolean) =>
    void submit(async () => {
      try {
        if (escalated && props.escalate) await props.escalate.run(viaSecondary)
        else await (secondary && props.secondary ? props.secondary.onConfirm() : props.onConfirm())
      } catch (err) {
        if (!escalated && props.escalate?.when(err)) {
          setEscalated(true)
          setRefusal(err)
          setViaSecondary(secondary)
          setError(errorText(err))
        }
        throw err
      }
    })
  return (
    <DialogShell
      title={(escalated && props.escalate?.title) || props.title}
      restoreFocus={props.restoreFocus}
      {...chromeOf(props)}
    >
      <div className={DIALOG_BODY}>
        <p className="whitespace-pre-line text-muted-foreground">
          {codeText(escalated && props.escalate?.body ? props.escalate.body(refusal) : props.body)}
        </p>
        {error && !(escalated && props.escalate?.body) && <ErrorLine>{error}</ErrorLine>}
        <div className={ACTIONS}>
          <Button variant="link" onClick={props.onClose}>
            {props.cancelLabel ?? "Cancel"}
          </Button>
          {props.secondary && !escalated && (
            <Button tone="danger" disabled={busy} onClick={() => go(true)}>
              {sentence(props.secondary.label)}
            </Button>
          )}
          <Button
            ref={confirm}
            tone={escalated ? "danger" : (props.tone ?? "danger")}
            disabled={busy}
            onClick={() => go(false)}
          >
            {sentence(escalated && props.escalate ? props.escalate.label : props.confirmLabel)}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

export interface Choice {
  readonly value: string
  readonly label: string
}

export function ChoiceDialog(
  props: {
    title: string
    choices: readonly Choice[]
    current?: string
    onPick: (value: string) => Promise<void>
  } & DialogChrome,
) {
  const start = Math.max(
    0,
    props.choices.findIndex((c) => c.value === props.current),
  )
  const [index, setIndex] = useState(start)
  const { busy, error, submit } = useSubmit(props.onClose)
  const pick = (value: string) => void submit(() => props.onPick(value))
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "j") setIndex((i) => Math.min(props.choices.length - 1, i + 1))
      else if (e.key === "ArrowUp" || e.key === "k") setIndex((i) => Math.max(0, i - 1))
      else if (e.key === "Enter") {
        const choice = props.choices[index]
        if (choice) pick(choice.value)
      } else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })
  return (
    <DialogShell title={props.title} {...chromeOf(props)}>
      <div className={DIALOG_BODY}>
        <ul className={CHOICES}>
          {props.choices.map((choice, i) => (
            <li key={choice.value}>
              <button
                type="button"
                aria-pressed={choice.value === props.current}
                disabled={busy}
                className={choiceRowClass(i === index)}
                onMouseEnter={() => setIndex(i)}
                onClick={() => pick(choice.value)}
              >
                <span className={CHOICE_GLYPH}>{choice.value === props.current && <Mark is="dot" />}</span>
                <span className={CHOICE_TITLE}>{choice.label}</span>
              </button>
            </li>
          ))}
        </ul>
        <ErrorLine>{error}</ErrorLine>
      </div>
    </DialogShell>
  )
}

export function DialogActions({
  busy,
  submitLabel,
  cancelLabel = "Cancel",
  onCancel,
}: {
  busy: boolean
  submitLabel: string
  cancelLabel?: string
  onCancel: () => void
}) {
  return (
    <div className={ACTIONS}>
      <Button variant="link" onClick={onCancel}>
        {cancelLabel}
      </Button>
      <Button type="submit" tone="primary" disabled={busy}>
        {sentence(submitLabel)}
      </Button>
    </div>
  )
}

export { errorText, useSubmit }
