import { cn } from "@sma1lboy/rove-ui/cn.ts"
import { PhoneChevron } from "@sma1lboy/rove-ui/phone.tsx"
import { FIELD_EDGE } from "@sma1lboy/rove-ui/recipes.ts"
import { type ReactNode, useState } from "react"
import { type InlineCommit, inlineEditKeyDown, settleInlineCommit } from "../../terminal/composer/ime.ts"
import { useInlineSave } from "../controls/inline-save.ts"
import { PAIR_SHORT_CODE } from "./pairing.ts"

export function PhoneConnectorSection(props: {
  label?: string
  trailing?: ReactNode
  hint?: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      {(props.label || props.trailing) && (
        <div className="flex items-center justify-between gap-3 px-4">
          {props.label ? (
            <h2 className="m-0 font-sans text-meta font-medium text-muted-foreground">{props.label}</h2>
          ) : (
            <span />
          )}
          {props.trailing}
        </div>
      )}
      <div className="flex flex-col gap-3">{props.children}</div>
      {props.hint && <p className="m-0 px-4 font-sans text-meta text-subtle-foreground">{props.hint}</p>}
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
    <div className="flex flex-col gap-1 px-4 py-3">
      <div className="flex min-w-0 items-center gap-2.5">
        {props.icon}
        <span className="min-w-0 flex-1 truncate font-sans text-title font-medium text-foreground">{props.title}</span>
        {props.badge && (
          <span className="min-w-0 flex-none truncate font-sans text-meta text-muted-foreground">{props.badge}</span>
        )}
      </div>
      {props.note && <p className="m-0 font-sans text-meta leading-[1.4] text-muted-foreground">{props.note}</p>}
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
      <span className="flex-none font-sans text-body text-muted-foreground">{props.label}</span>
      <span
        className={cn(
          "ml-auto flex min-w-0 items-center gap-1 font-sans text-body",
          props.accent ? "font-medium text-primary" : "text-foreground",
        )}
      >
        {props.value && <span className="min-w-0 truncate">{props.value}</span>}
        {props.chevron && <PhoneChevron />}
      </span>
    </>
  )
  if (!props.onClick) {
    return <div className="flex min-h-12 items-center gap-3 px-4 py-2">{body}</div>
  }
  return (
    <button
      type="button"
      disabled={props.disabled}
      className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left hover:bg-accent active:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-50"
      onClick={props.onClick}
    >
      {body}
    </button>
  )
}

const ACTION_TONE = {
  accent: "text-primary font-medium",
  danger: "text-destructive",
  ink: "text-foreground",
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
        "flex min-h-12 w-full items-center justify-center px-4 py-2 font-sans text-body hover:bg-accent active:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-50",
        ACTION_TONE[props.tone ?? "ink"],
      )}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
}

const LINK_TONE = {
  accent: "text-primary",
  danger: "text-destructive",
  muted: "text-muted-foreground",
} as const

export function PairCodeButton(props: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={props.label}
      className={cn(
        PAIR_SHORT_CODE,
        "-mx-2 cursor-pointer rounded-control px-2 hover:bg-accent active:bg-accent focus-visible:outline-1 focus-visible:outline-ring",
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
        "-mx-2 inline-flex min-h-9 flex-none items-center rounded-control px-2 font-sans text-meta font-medium hover:bg-accent active:bg-accent focus-visible:outline-1 focus-visible:outline-ring disabled:opacity-50",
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
    <div className="flex flex-col gap-1 px-4 py-2">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className="min-w-0 font-sans text-meta text-muted-foreground">{props.label}</span>
        {props.trailing}
      </div>
      {props.children && (
        <div className="min-w-0 font-sans text-body leading-[1.4] text-foreground">{props.children}</div>
      )}
    </div>
  )
}

export function PhoneConnectorInlineEdit(props: {
  initial: string
  placeholder?: string
  saveLabel: string
  cancelLabel: string
  onCommit: InlineCommit
  onDone: () => void
}) {
  const [value, setValue] = useState(props.initial)
  const { save } = useInlineSave(props.onCommit)
  return (
    <div className="flex flex-col gap-2 pt-1">
      <input
        // biome-ignore lint/a11y/noAutofocus: opened by the tap that asked for it
        autoFocus
        className={`w-full min-w-0 rounded-control ${FIELD_EDGE} bg-card/65 px-3 py-2 font-sans text-display text-foreground focus:outline-none`}
        placeholder={props.placeholder}
        value={value}
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => inlineEditKeyDown(e, value, save, props.onDone)}
      />
      <div className="flex items-center justify-end gap-3">
        <PhoneConnectorLink tone="muted" onClick={props.onDone}>
          {props.cancelLabel}
        </PhoneConnectorLink>
        <PhoneConnectorLink tone="accent" onClick={() => settleInlineCommit(save(value), props.onDone)}>
          {props.saveLabel}
        </PhoneConnectorLink>
      </div>
    </div>
  )
}
