import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { createPortal, flushSync } from "react-dom"
import { t, useLocale } from "../../i18n/index.ts"
import { useStore } from "../../store.ts"
import {
  ADDRESS_CLEAR,
  ADDRESS_CLEAR_DISC,
  BROWSER_BAR,
  BROWSER_BAR_FAR,
  BROWSER_MACHINE,
  BROWSER_URL,
  BROWSER_URL_EDIT,
} from "../../ui/shell/panel.ts"
import { atRest, elideToBar } from "../browser-url.ts"
import { addressEdit, addressSlot } from "./address-slot.tsx"

export function AddressBar(props: {
  address: string
  path: string | null
  root: string | undefined
  invalid: boolean
  settled: number
  machine: string | undefined
  before: ReactNode
  after: ReactNode
  hidden: boolean
  label: string | undefined
  onGo: (input: string) => void
  onLeave: () => void
}) {
  useLocale()
  const { address, path, root, machine, label } = props
  const slot = useStore(addressSlot)
  const inHead = label === undefined ? null : slot
  const [draft, setDraft] = useState(address)
  const [editing, setEditing] = useState(false)
  const pressedIn = useRef(false)
  const sent = useRef(false)
  const bar = useRef<HTMLInputElement>(null)
  const [barWidth, setBarWidth] = useState(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the same address asked for again is a cue too
  useEffect(() => setDraft(address), [address, props.settled])
  // biome-ignore lint/correctness/useExhaustiveDependencies: the field is another element in the phone's head
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const watch = new ResizeObserver(() => setBarWidth(el.clientWidth))
    watch.observe(el)
    return () => watch.disconnect()
  }, [inHead])

  const selectAll = (el: HTMLInputElement) =>
    inHead ? el.setSelectionRange(0, el.value.length, "backward") : el.select()
  const close = () => {
    pressedIn.current = false
    setEditing(false)
    if (!inHead || sent.current) return
    setDraft(address)
    props.onLeave()
  }
  const closing = useRef(close)
  closing.current = close
  const inHeadEdit = editing && inHead !== null
  useEffect(() => {
    if (!inHeadEdit) return
    addressEdit.set({
      cancel: () => {
        bar.current?.blur()
        closing.current()
      },
    })
    return () => addressEdit.set(null)
  }, [inHeadEdit])

  const untouched = draft === address
  const resting = !editing && untouched ? atRest(draft, path, root) : draft
  const shown =
    inHead && !editing && untouched
      ? label
      : path === null || editing || !bar.current
        ? resting
        : elideToBar(bar.current, resting, barWidth)

  const form = (
    <form
      className={props.hidden ? "hidden" : machine ? BROWSER_BAR_FAR : BROWSER_BAR}
      onSubmit={(e) => {
        e.preventDefault()
        sent.current = true
        bar.current?.blur()
        sent.current = false
        props.onGo(draft)
      }}
    >
      {props.before}
      {machine && !inHeadEdit && (
        <span className={BROWSER_MACHINE} title={t("browser.onMachine", { machine })} data-browser-machine="">
          {machine}
        </span>
      )}
      <input
        ref={bar}
        className={`browser-url ${inHead ? "font-sans" : "mono"} ${BROWSER_URL} ${inHeadEdit ? BROWSER_URL_EDIT : ""}`}
        value={shown}
        placeholder={t("browser.placeholder")}
        onMouseDown={(e) => {
          pressedIn.current = document.activeElement !== e.currentTarget
        }}
        onFocus={(e) => {
          flushSync(() => setEditing(true))
          if (!pressedIn.current) selectAll(e.currentTarget)
        }}
        onMouseUp={(e) => {
          const el = e.currentTarget
          if (!pressedIn.current) return
          pressedIn.current = false
          if (el.selectionStart !== el.selectionEnd) return
          e.preventDefault()
          selectAll(el)
        }}
        onBlur={(e) => {
          if (!inHead || document.activeElement !== e.currentTarget) close()
        }}
        aria-label={t("browser.address")}
        aria-invalid={props.invalid}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        inputMode="url"
        enterKeyHint="go"
        onChange={(e) => setDraft(e.target.value)}
      />
      {inHeadEdit && draft !== "" && (
        <Button
          variant="row"
          className={ADDRESS_CLEAR}
          title={t("browser.clearAddress")}
          aria-label={t("browser.clearAddress")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setDraft("")
            bar.current?.focus()
          }}
        >
          <span className={ADDRESS_CLEAR_DISC}>
            <Icon name="close" size="xs" />
          </span>
        </Button>
      )}
      {props.after}
    </form>
  )
  return inHead ? createPortal(form, inHead) : form
}
