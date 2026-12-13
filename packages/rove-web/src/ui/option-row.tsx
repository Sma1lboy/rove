import type { ReactNode } from "react"
import type { Choice } from "../new-session.ts"
import { CHECK, CLIP, DIM, OPTION_DETAIL, OPTION_TEXT, rowClass } from "./composer.ts"
import { Mark } from "./glyph.tsx"

export type Option = Choice & {
  readonly mark?: ReactNode
  readonly dim?: boolean
  readonly disabled?: boolean
  readonly pinned?: boolean
  readonly note?: string
  readonly detail?: string
}

export function OptionRow(props: {
  option: Option
  checked: boolean
  multi: boolean
  cursor: boolean
  digit?: number
  onHover: () => void
  onPick: () => void
}) {
  return (
    <button
      type="button"
      role={props.multi ? "menuitemcheckbox" : "menuitemradio"}
      aria-checked={props.checked}
      tabIndex={-1}
      disabled={props.option.disabled}
      className={rowClass({ cursor: props.cursor, dim: props.option.dim })}
      onMouseMove={props.onHover}
      onClick={props.onPick}
    >
      {props.option.mark && <span className="flex-none self-center">{props.option.mark}</span>}
      {props.option.detail ? (
        <span className={OPTION_TEXT}>
          <span className={CLIP}>{props.option.label}</span>
          <span className={OPTION_DETAIL}>{props.option.detail}</span>
        </span>
      ) : (
        <span className={CLIP}>{props.option.label}</span>
      )}
      {props.option.note && <span className={`${DIM} ml-auto flex-none text-warning`}>{props.option.note}</span>}
      {props.checked ? (
        <span className={CHECK} aria-hidden="true">
          <Mark is="check" />
        </span>
      ) : (
        props.digit !== undefined &&
        !props.option.disabled && (
          <span className={`${DIM} flex-none keys-only text-muted-foreground`}>{props.digit}</span>
        )
      )}
    </button>
  )
}
