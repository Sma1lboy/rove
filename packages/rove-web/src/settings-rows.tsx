import { type ReactNode, useCallback, useEffect, useId, useState } from "react"
import type { BridgeClient } from "./bridge.ts"
import { errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import { lastReply, requestRemembered } from "./remembered.ts"
import { Button } from "./ui/button.tsx"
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
  useEffect(() => setDraft(String(props.value)), [props.value])
  const parse = (raw: string) => (raw.trim() !== "" && Number.isInteger(Number(raw)) ? Number(raw) : null)
  const save = () => {
    const typed = parse(draft)
    const next = typed === null ? props.value : Math.min(props.max, Math.max(props.min, typed))
    if (next !== props.value) props.onCommit(next)
    else setDraft(String(props.value))
  }
  return (
    <Row settingId={props.settingId} label={props.label} hint={props.hint}>
      <input
        className={SETTINGS_NUMBER}
        type={props.live ? "number" : undefined}
        min={props.min}
        max={props.max}
        inputMode="numeric"
        value={draft}
        aria-label={props.ariaLabel ?? props.label}
        onChange={(e) => {
          setDraft(e.target.value)
          const typed = parse(e.target.value)
          if (props.live && typed !== null && typed >= props.min && typed <= props.max && typed !== props.value)
            props.onCommit(typed)
        }}
        onBlur={save}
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
  onCommit: (next: string) => void
}) {
  const listId = useId()
  const [draft, setDraft] = useState(props.value)
  useEffect(() => setDraft(props.value), [props.value])
  const commit = (raw: string) => {
    const next = raw.trim()
    if (next !== props.value) props.onCommit(next)
    else setDraft(props.value)
  }
  return (
    <Row settingId={props.settingId} label={props.label} hint={props.hint} sample={props.sample?.(draft)}>
      <div className={SETTINGS_FONT_WRAP}>
        <input
          className={SETTINGS_FONT_INPUT}
          value={draft}
          spellCheck={false}
          autoComplete="off"
          list={props.suggest?.length ? listId : undefined}
          placeholder={props.placeholder}
          aria-label={props.label}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commit(draft)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              e.currentTarget.blur()
            } else if (e.key === "Escape" && draft !== props.value) {
              e.stopPropagation()
              setDraft(props.value)
            }
          }}
        />
        {props.suggest && props.suggest.length > 0 && (
          <datalist id={listId}>
            {props.suggest.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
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
