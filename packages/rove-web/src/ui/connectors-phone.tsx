import { type ReactNode, useState } from "react"
import { composing } from "../ime.ts"
import { Chevron } from "./chevron.tsx"
import { cn } from "./cn.ts"
import { PAIR_SHORT_CODE } from "./pairing.ts"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "./sheet.tsx"
import { FIELD_EDGE } from "./text.ts"

export function PhoneConnectorSection(props: {
  label?: string
  trailing?: ReactNode
  hint?: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      {(props.label || props.trailing) && (
        <div className="flex items-center justify-between gap-3 px-3">
          {props.label ? <h2 className="m-0 font-sans text-meta font-normal text-subtle">{props.label}</h2> : <span />}
          {props.trailing}
        </div>
      )}
      <div className="flex flex-col gap-3">{props.children}</div>
      {props.hint && <p className="m-0 px-3 font-sans text-meta text-subtle">{props.hint}</p>}
    </section>
  )
}

export function PhoneConnectorHeader(props: {
  icon?: ReactNode
  title: ReactNode
  badge?: ReactNode
  note?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1 px-3 py-3">
      <div className="flex min-w-0 items-center gap-2.5">
        {props.icon}
        <span className="min-w-0 flex-1 truncate font-sans text-title font-medium text-ink">{props.title}</span>
        {props.badge && (
          <span className="min-w-0 flex-none truncate font-mono text-meta text-muted">{props.badge}</span>
        )}
      </div>
      {props.note && <p className="m-0 font-sans text-meta leading-[1.4] text-muted">{props.note}</p>}
    </div>
  )
}

export function PhoneConnectorRow(props: {
  label: ReactNode
  value?: ReactNode
  accent?: boolean
  chevron?: boolean
  disabled?: boolean
  onClick?: () => void
}) {
  const body = (
    <>
      <span className="flex-none font-sans text-body text-muted">{props.label}</span>
      <span
        className={cn(
          "ml-auto flex min-w-0 items-center gap-1.5 font-sans text-body",
          props.accent ? "font-medium text-accent" : "text-ink",
        )}
      >
        {props.value && <span className="min-w-0 truncate">{props.value}</span>}
        {props.chevron && <Chevron right className="flex-none text-subtle" />}
      </span>
    </>
  )
  if (!props.onClick) {
    return <div className="flex min-h-12 items-center gap-3 px-3 py-2">{body}</div>
  }
  return (
    <button
      type="button"
      disabled={props.disabled}
      className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left hover:bg-hover active:bg-hover focus-visible:bg-hover focus-visible:outline-none disabled:opacity-50"
      onClick={props.onClick}
    >
      {body}
    </button>
  )
}

const ACTION_TONE = {
  accent: "text-accent font-medium",
  danger: "text-error",
  ink: "text-ink",
} as const

export function PhoneConnectorActionRow(props: {
  tone?: keyof typeof ACTION_TONE
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      disabled={props.disabled}
      className={cn(
        "flex min-h-12 w-full items-center justify-center px-3 py-2 font-sans text-body hover:bg-hover active:bg-hover focus-visible:bg-hover focus-visible:outline-none disabled:opacity-50",
        ACTION_TONE[props.tone ?? "ink"],
      )}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

const LINK_TONE = {
  accent: "text-accent",
  danger: "text-error",
  muted: "text-muted",
} as const

export function PairCodeButton(props: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={props.label}
      className={cn(
        PAIR_SHORT_CODE,
        "-mx-1.5 cursor-pointer rounded-xs px-1.5 hover:bg-hover active:bg-hover focus-visible:outline-1 focus-visible:outline-focus",
      )}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

export function PhoneConnectorLink(props: {
  tone?: keyof typeof LINK_TONE
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      disabled={props.disabled}
      className={cn(
        "-mx-1.5 inline-flex min-h-9 flex-none items-center rounded-xs px-1.5 font-sans text-meta font-medium hover:bg-hover active:bg-hover focus-visible:outline-1 focus-visible:outline-focus disabled:opacity-50",
        LINK_TONE[props.tone ?? "accent"],
      )}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

export function PhoneConnectorStackRow(props: {
  label: ReactNode
  trailing?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1 px-3 py-2.5">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className="min-w-0 font-sans text-meta text-muted">{props.label}</span>
        {props.trailing}
      </div>
      {props.children && <div className="min-w-0 font-sans text-body leading-[1.4] text-ink">{props.children}</div>}
    </div>
  )
}

export function PhoneConnectorInlineEdit(props: {
  initial: string
  placeholder?: string
  saveLabel: string
  cancelLabel: string
  onCommit: (value: string) => void
  onDone: () => void
}) {
  const [value, setValue] = useState(props.initial)
  return (
    <div className="flex flex-col gap-2 pt-1">
      <input
        // biome-ignore lint/a11y/noAutofocus: opened by the tap that asked for it
        autoFocus
        className={`w-full min-w-0 rounded-sm ${FIELD_EDGE} bg-surface/65 px-2.5 py-2 font-sans text-display text-ink focus:outline-none`}
        placeholder={props.placeholder}
        value={value}
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (composing(e)) return
          if (e.key === "Enter") {
            props.onCommit(value)
            props.onDone()
          } else if (e.key === "Escape") {
            e.stopPropagation()
            props.onDone()
          }
        }}
      />
      <div className="flex items-center justify-end gap-3">
        <PhoneConnectorLink tone="muted" onClick={props.onDone}>
          {props.cancelLabel}
        </PhoneConnectorLink>
        <PhoneConnectorLink
          tone="accent"
          onClick={() => {
            props.onCommit(value)
            props.onDone()
          }}
        >
          {props.saveLabel}
        </PhoneConnectorLink>
      </div>
    </div>
  )
}

export function PhoneConfirmSheet(props: {
  title: string
  body: string
  confirmLabel: string
  cancelLabel: string
  busy?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Sheet label={props.title} title={props.title} onClose={props.onClose}>
      {(close) => (
        <div className={SHEET_LIST}>
          <p className="m-0 px-2 pb-3 font-sans text-meta leading-[1.45] text-muted">{props.body}</p>
          <hr className={SHEET_SEP} />
          <SheetRow
            tone="danger"
            disabled={props.busy}
            onClick={() => {
              props.onConfirm()
              close()
            }}
          >
            {props.confirmLabel}
          </SheetRow>
          <hr className={SHEET_SEP} />
          <SheetRow tone="cancel" onClick={close}>
            {props.cancelLabel}
          </SheetRow>
        </div>
      )}
    </Sheet>
  )
}
