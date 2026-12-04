import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react"
import type { BridgeClient } from "./bridge.ts"
import { errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { menu } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { Segmented } from "./ui/segmented.tsx"
import { Select } from "./ui/select.tsx"
import {
  ROW_NAME,
  ROW_UNDER,
  SETTINGS_CONTROL,
  SETTINGS_FLASH,
  SETTINGS_FONT_INPUT,
  SETTINGS_FONT_WRAP,
  SETTINGS_GROUP,
  SETTINGS_GROUP_HINT,
  SETTINGS_GROUP_LABEL,
  SETTINGS_NAME,
  SETTINGS_NOTE,
  SETTINGS_NUMBER,
  SETTINGS_ROW,
  SETTINGS_ROWS,
  SETTINGS_ROW_INLINE,
  SETTINGS_ROW_STACK,
  SETTINGS_SAMPLE,
  SETTINGS_SEARCH_CLEAR,
  SETTINGS_STATUS,
  SETTINGS_TEXT,
  SETTINGS_VALUE,
} from "./ui/settings.ts"
import { Switch } from "./ui/switch.tsx"

export function Group(props: { title?: string; hint?: string; settingId?: string; children: ReactNode }) {
  return (
    <section
      className={props.settingId ? `${SETTINGS_GROUP} ${SETTINGS_FLASH}` : SETTINGS_GROUP}
      data-setting-id={props.settingId}
    >
      {props.title && <h2 className={SETTINGS_GROUP_LABEL}>{props.title}</h2>}
      {props.hint && <p className={SETTINGS_GROUP_HINT}>{props.hint}</p>}
      <div className={SETTINGS_ROWS}>{props.children}</div>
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
      {props.hint && <span className={`${SETTINGS_NOTE} ${ROW_UNDER}`}>{props.hint}</span>}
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
  onChange: (next: boolean) => void
}) {
  const id = useId()
  return (
    <Row label={props.label} hint={props.hint} labelId={id} settingId={props.settingId} inline>
      <Switch
        on={props.checked}
        aria-labelledby={id}
        disabled={props.disabled}
        onClick={() => props.onChange(!props.checked)}
      />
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
  onPick: (next: T) => void
}) {
  const Control = fitsJoined(props.picks, useNarrow()) ? Segmented : Select
  return (
    <Row label={props.label} hint={props.hint} sample={props.sample} settingId={props.settingId}>
      <Control label={props.label} value={props.value} picks={props.picks} onPick={props.onPick} />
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

export function useSectionReply<T>(client: BridgeClient, op: string) {
  const [value, setValue] = useState<T | undefined>(() => lastReply<T>(client, op))
  const [failed, setFailed] = useState<string | null>(null)
  const reload = useCallback(
    () =>
      requestRemembered<T>(client, op).then(
        (reply) => {
          setValue(reply)
          setFailed(null)
        },
        (e) => setFailed(errorText(e)),
      ),
    [client, op],
  )
  useEffect(() => client.onOpen(() => void reload()), [client, reload])
  return { value, failed, reload }
}

export function SectionPending(props: { failed: string | null; onRetry: () => void }) {
  if (props.failed === null) return <p className={SETTINGS_STATUS}>{t("preview.loading")}</p>
  return (
    <p className={SETTINGS_STATUS}>
      {t("settings.loadFailed", { error: props.failed })} <Button onClick={props.onRetry}>{t("settings.retry")}</Button>
    </p>
  )
}

export function IntRow(props: {
  settingId: string
  label: string
  hint?: string
  ariaLabel?: string
  value: number
  min: number
  max: number
  live?: boolean
  onCommit: (next: number) => void
}) {
  const [draft, setDraft] = useState(String(props.value))
  const inputRef = useRef<HTMLInputElement>(null)
  const shown = useRef(props.value)
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    shown.current = props.value
    setDraft(String(props.value))
  }, [props.value])
  const apply = useRef<(to: number) => void>(() => {})
  apply.current = (to) => {
    const { min, max, value, onCommit } = latest.current
    const next = Math.min(max, Math.max(min, Math.round(to)))
    shown.current = next
    setDraft(String(next))
    if (next !== value) onCommit(next)
  }
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      apply.current(shown.current + (e.deltaY < 0 ? 1 : -1))
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])
  const parse = (raw: string) => (raw.trim() !== "" && Number.isInteger(Number(raw)) ? Number(raw) : null)
  return (
    <Row settingId={props.settingId} label={props.label} hint={props.hint}>
      <input
        ref={inputRef}
        className={`${SETTINGS_NUMBER} cursor-row-resize`}
        type={props.live ? "number" : undefined}
        min={props.min}
        max={props.max}
        inputMode="numeric"
        value={draft}
        title={t("settings.general.dragToResize")}
        aria-label={props.ariaLabel ?? props.label}
        onChange={(e) => {
          setDraft(e.target.value)
          const typed = parse(e.target.value)
          if (props.live && typed !== null && typed >= props.min && typed <= props.max) apply.current(typed)
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          const start = { y: e.clientY, value: shown.current }
          const move = (ev: PointerEvent) => {
            const dy = start.y - ev.clientY
            if (Math.abs(dy) < 3) return
            ev.preventDefault()
            apply.current(start.value + Math.round(dy / 6))
          }
          const up = () => {
            window.removeEventListener("pointermove", move)
            window.removeEventListener("pointerup", up)
          }
          window.addEventListener("pointermove", move)
          window.addEventListener("pointerup", up)
        }}
        onBlur={() => {
          const typed = parse(draft)
          if (typed === null) setDraft(String(props.value))
          else apply.current(typed)
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
    </Row>
  )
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
  onPreview?: (next: string) => void
  onRevert?: () => void
  onCommit: (next: string) => void
}) {
  const [draft, setDraft] = useState(props.value)
  const wrapRef = useRef<HTMLDivElement>(null)
  const hasSuggest = (props.suggest?.length ?? 0) > 0
  useEffect(() => setDraft(props.value), [props.value])
  const commit = (raw: string) => {
    const next = raw.trim()
    if (next !== props.value) props.onCommit(next)
    else {
      setDraft(props.value)
      props.onRevert?.()
    }
  }
  const suggest = props.suggest ?? []
  const openSuggest = (anchor: HTMLElement) => {
    const box = (wrapRef.current ?? anchor).getBoundingClientRect()
    menu.set({
      x: box.left,
      y: box.bottom + 4,
      right: box.right,
      minWidth: box.width,
      start: Math.max(suggest.indexOf(draft), 0),
      target: anchor,
      items: suggest.map((value) => ({
        label: value,
        checked: value === draft,
        run: () => {
          setDraft(value)
          commit(value)
        },
      })),
    })
  }
  const stepRef = useRef<(delta: number) => void>(() => {})
  stepRef.current = (delta) => {
    const list = props.suggest ?? []
    if (list.length === 0) return
    const at = Math.min(list.length - 1, Math.max(0, list.indexOf(draft) + delta))
    setDraft(list[at] ?? draft)
    commit(list[at] ?? draft)
  }
  useEffect(() => {
    const el = wrapRef.current
    if (!el || !hasSuggest) return
    const onWheel = (e: WheelEvent) => {
      if (!(e.target as Element | null)?.closest?.('[aria-haspopup="menu"]')) return
      e.preventDefault()
      stepRef.current(e.deltaY < 0 ? -1 : 1)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [hasSuggest])
  return (
    <Row settingId={props.settingId} label={props.label} hint={props.hint} sample={props.sample?.(draft)}>
      <div ref={wrapRef} className={SETTINGS_FONT_WRAP}>
        <input
          className={SETTINGS_FONT_INPUT}
          value={draft}
          spellCheck={false}
          autoComplete="off"
          placeholder={props.placeholder}
          aria-label={props.label}
          onChange={(e) => {
            setDraft(e.target.value)
            props.onPreview?.(e.target.value.trim())
          }}
          onBlur={() => commit(draft)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              e.currentTarget.blur()
            } else if (e.key === "Escape" && draft !== props.value) {
              e.stopPropagation()
              setDraft(props.value)
              props.onRevert?.()
            } else if (e.key === "ArrowDown" && suggest.length > 0) {
              e.preventDefault()
              openSuggest(e.currentTarget)
            }
          }}
        />
        {suggest.length > 0 && (
          <Button
            variant="row"
            aria-label={props.label}
            aria-haspopup="menu"
            className={`absolute top-1/2 ${draft.length > 0 ? "right-7" : "right-2.5"} grid size-5.5 -translate-y-1/2 place-items-center text-subtle hover:text-ink`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => openSuggest(e.currentTarget)}
          >
            <Chevron />
          </Button>
        )}
        {draft.length > 0 && (
          <Button
            variant="row"
            className={SETTINGS_SEARCH_CLEAR}
            aria-label={props.clearLabel}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setDraft("")
              commit("")
            }}
          >
            ×
          </Button>
        )}
      </div>
    </Row>
  )
}
