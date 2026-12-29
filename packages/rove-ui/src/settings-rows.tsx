import { type ReactNode, useEffect, useId, useRef, useState } from "react"
import { codeText } from "./code-text"
import { ErrorLine } from "./error-line"
import { useHeld } from "./forms/held"
import { Menu } from "./menu"
import type { MenuState } from "./menu-items"
import { MenuSheet } from "./menu-sheet"
import { NumberField } from "./number-field"
import { usePhoneWide } from "./phone-wide"
import { Segmented } from "./segmented"
import { Select } from "./select"
import {
  ROW_NAME,
  ROW_UNDER,
  SETTINGS_CONTROL,
  SETTINGS_FLASH,
  SETTINGS_GROUP,
  SETTINGS_GROUP_FOOT,
  SETTINGS_GROUP_LABEL,
  SETTINGS_NAME,
  SETTINGS_NOTE,
  SETTINGS_ROW,
  SETTINGS_ROWS,
  SETTINGS_ROW_INLINE,
  SETTINGS_ROW_STACK,
  SETTINGS_SAMPLE,
  SETTINGS_TEXT,
  SETTINGS_VALUE,
} from "./settings-recipes"
import { type Flip, Switch } from "./switch"
import { TextField } from "./text-field"

export function Group(props: { title?: string; hint?: string; settingId?: string; children: ReactNode }) {
  return (
    <section
      className={props.settingId ? `${SETTINGS_GROUP} ${SETTINGS_FLASH}` : SETTINGS_GROUP}
      data-setting-id={props.settingId}
    >
      {props.title && <h2 className={SETTINGS_GROUP_LABEL}>{props.title}</h2>}
      <div className={SETTINGS_ROWS}>{props.children}</div>
      {props.hint && <p className={SETTINGS_GROUP_FOOT}>{codeText(props.hint)}</p>}
    </section>
  )
}

export function Row(props: {
  label: ReactNode
  hint?: ReactNode
  sample?: ReactNode
  children?: ReactNode
  inline?: boolean
  stack?: boolean
  labelId?: string
  settingId?: string
}) {
  const text = (
    <div className={SETTINGS_TEXT}>
      <span id={props.labelId} className={`${SETTINGS_NAME} ${ROW_NAME}`}>
        {props.label}
      </span>
      {props.hint && <span className={`${SETTINGS_NOTE} ${ROW_UNDER}`}>{codeText(props.hint)}</span>}
      {props.sample && <span className={`${SETTINGS_SAMPLE} ${ROW_UNDER}`}>{props.sample}</span>}
    </div>
  )
  const flash = props.settingId ? ` ${SETTINGS_FLASH}` : ""
  if (props.stack) {
    return (
      <div className={`${SETTINGS_ROW_STACK}${flash}`} data-setting-id={props.settingId}>
        {text}
        {props.children}
      </div>
    )
  }
  return (
    <div className={`${props.inline ? SETTINGS_ROW_INLINE : SETTINGS_ROW}${flash}`} data-setting-id={props.settingId}>
      {text}
      {props.children && <div className={SETTINGS_CONTROL}>{props.children}</div>}
    </div>
  )
}

export function Toggle(props: {
  label: string
  hint?: string
  checked: boolean
  disabled?: boolean
  settingId?: string
  onChange: Flip
}) {
  const id = useId()
  return (
    <Row label={props.label} hint={props.hint} labelId={id} settingId={props.settingId} inline>
      <Switch on={props.checked} aria-labelledby={id} disabled={props.disabled} onFlip={props.onChange} />
    </Row>
  )
}

export interface Pick<T extends string | number> {
  readonly value: T
  readonly label: string
}

const SEGMENT_CHARS = 36

const WIDE = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/

const PHONE_SEGMENT_CHARS = 20

export function fitsJoined(picks: readonly { readonly label: string }[], phone = false): boolean {
  let width = 0
  for (const pick of picks) for (const ch of pick.label) width += WIDE.test(ch) ? 2 : 1
  return phone ? picks.length === 2 && width <= PHONE_SEGMENT_CHARS : picks.length <= 4 && width <= SEGMENT_CHARS
}

export function Choice<T extends string | number>(props: {
  label: string
  hint?: string
  sample?: ReactNode
  value: T
  picks: readonly Pick<T>[]
  settingId?: string
  onPick: (next: T) => unknown
  narrow?: boolean
  openMenu?: (state: MenuState) => void
}) {
  const measured = usePhoneWide()
  const narrow = props.narrow ?? measured
  const [shown, pick] = useHeld(props.value, props.onPick)
  const view = { label: props.label, value: shown, picks: props.picks, onPick: pick }
  return (
    <Row label={props.label} hint={props.hint} sample={props.sample} settingId={props.settingId}>
      {fitsJoined(props.picks, narrow) ? (
        <Segmented {...view} />
      ) : (
        <Select {...view} narrow={() => narrow} openMenu={props.openMenu} />
      )}
    </Row>
  )
}

export function ReadOnlyRow(props: { label: string; value: string; note?: string; settingId?: string }) {
  return (
    <Row label={props.label} hint={props.note} settingId={props.settingId}>
      <span className={SETTINGS_VALUE}>{props.value}</span>
    </Row>
  )
}

export function IntRow(props: {
  settingId: string
  label: string
  hint?: string
  ariaLabel?: string
  sample?: ReactNode
  value: number
  min: number
  max: number
  step?: number
  live?: boolean
  onCommit: (next: number) => void
}) {
  return (
    <Row settingId={props.settingId} label={props.label} hint={props.hint} sample={props.sample}>
      <NumberField
        label={props.ariaLabel ?? props.label}
        value={props.value}
        min={props.min}
        max={props.max}
        step={props.step}
        live={props.live}
        onCommit={props.onCommit}
      />
    </Row>
  )
}

const isThenable = (value: unknown): value is PromiseLike<unknown> => {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return false
  return "then" in value && typeof value.then === "function"
}

export function TextRow(props: {
  settingId: string
  label: string
  hint?: string
  placeholder?: string
  clearLabel: string
  value: string
  suggest?: readonly string[]
  sample?: (draft: string) => ReactNode
  onCommit: (next: string) => unknown
  openMenu?: (state: MenuState) => void
}) {
  const [own, setOwn] = useState<MenuState | null>(null)
  const show = props.openMenu ?? setOwn
  const phone = usePhoneWide()
  const [draft, setDraft] = useState(props.value)
  const [error, setError] = useState<string | null>(null)
  const attempt = useRef(0)
  const cancel = useRef(false)
  const typing = useRef(false)
  const lastSent = useRef<string | null>(null)
  useEffect(() => {
    if (typing.current) return
    setDraft(props.value)
    lastSent.current = null
  }, [props.value])
  const commit = (raw: string, force = false) => {
    typing.current = false
    if (cancel.current) {
      cancel.current = false
      return
    }
    const next = raw.trim()
    if (next === props.value) {
      lastSent.current = null
      setDraft(props.value)
      return
    }
    if (!force && next === lastSent.current) return
    lastSent.current = next
    const token = ++attempt.current
    setError(null)
    const reply = props.onCommit(next)
    if (!isThenable(reply)) return
    void Promise.resolve(reply).then(
      () => {
        if (token === attempt.current) lastSent.current = null
      },
      (err: unknown) => {
        if (token !== attempt.current) return
        lastSent.current = null
        setDraft(next)
        setError(err instanceof Error ? err.message : String(err))
      },
    )
  }
  const pick = (value: string) => {
    setDraft(value)
    commit(value)
  }
  const suggest = props.suggest ?? []
  return (
    <Row settingId={props.settingId} label={props.label} hint={props.hint} sample={props.sample?.(draft)}>
      {!props.openMenu &&
        (own && phone ? (
          <MenuSheet state={own} onClose={() => setOwn(null)} />
        ) : (
          <Menu state={own} onClose={() => setOwn(null)} />
        ))}
      <div className="flex min-w-0 flex-col items-end gap-1">
        <TextField
          label={props.label}
          value={draft}
          placeholder={props.placeholder}
          clearLabel={props.clearLabel}
          invalid={error !== null}
          onChange={(next) => {
            attempt.current += 1
            typing.current = true
            lastSent.current = null
            setError(null)
            setDraft(next)
          }}
          onBlur={() => commit(draft)}
          onClear={() => pick("")}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === "Enter") {
              e.preventDefault()
              commit(draft, true)
              e.currentTarget.blur()
            } else if (e.key === "Escape") {
              e.preventDefault()
              e.stopPropagation()
              e.nativeEvent.stopImmediatePropagation()
              if (draft !== props.value) {
                attempt.current += 1
                cancel.current = true
                typing.current = false
                lastSent.current = null
                setError(null)
                setDraft(props.value)
              }
              e.currentTarget.blur()
            }
          }}
          onOpen={
            suggest.length > 0
              ? (box, target) =>
                  show({
                    x: box.left,
                    y: box.bottom + 4,
                    right: box.right,
                    minWidth: box.width,
                    start: Math.max(suggest.indexOf(draft), 0),
                    target,
                    items: suggest.map((value) => ({ label: value, checked: value === draft, run: () => pick(value) })),
                  })
              : undefined
          }
        />
        <ErrorLine className="text-right">{error}</ErrorLine>
      </div>
    </Row>
  )
}
