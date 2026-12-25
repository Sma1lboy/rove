import {
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxClear,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxGroupLabel,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxItemText,
  ComboboxList,
  ComboboxSeparator,
  ComboboxTrigger,
  ComboboxValue,
  Combobox as Root,
} from "@ui-sdk/react/combobox"
import { Fragment, type ReactNode, useState } from "react"
import { Chevron } from "../chevron"
import { cn } from "../cn"
import { Dots } from "../dots"
import { Mark } from "../glyph"
import { Icon, type IconName } from "../icon"
import { EASE_COLORS, FIELD_EDGE, FORM_HEIGHT } from "../recipes"
import {
  MATCH,
  POPUP,
  POPUP_EMPTY,
  POPUP_HEADING,
  POPUP_ROW,
  POPUP_RULE,
  TAG,
  TAGS_FRAME,
  TAGS_INPUT,
  TAG_REMOVE,
} from "./popup"

export interface ComboOption<T extends string = string> {
  readonly value: T
  readonly label: string
  readonly detail?: string
  readonly icon?: IconName
  readonly keywords?: readonly string[]
  readonly disabled?: boolean
}
export interface ComboGroup<T extends string = string> {
  readonly heading: string
  readonly options: readonly ComboOption<T>[]
}

type Shared<T extends string> = {
  label: string
  options: readonly (ComboOption<T> | ComboGroup<T>)[]
  placeholder?: string
  empty?: ReactNode
  loading?: ReactNode
  clearLabel?: string
  openLabel?: string
  invalid?: boolean
  disabled?: boolean
  required?: boolean
  name?: string
  className?: string
}
type One<T extends string> = { value: T | null; onPick: (next: T | null) => void; values?: undefined }
type Many<T extends string> = { values: readonly T[]; onChange: (next: T[]) => void; max?: number }

const SIDE =
  "grid flex-none cursor-pointer place-items-center rounded-full text-subtle-foreground transition-colors duration-120 ease-out hover:text-foreground data-disabled:cursor-default motion-reduce:transition-none"
const FRAME = `${FIELD_EDGE} ${EASE_COLORS} has-data-disabled:opacity-50 has-data-disabled:hover:bg-control`
const BOX =
  "grid size-4 flex-none place-items-center rounded-[min(var(--radius-xs),var(--radius-item))] border-hairline border-border-strong bg-panel text-[11px] text-primary-foreground transition-[background-color,border-color] duration-120 ease-out *:scale-50 *:opacity-0 *:transition-[scale,opacity] *:duration-150 *:ease-snap group-data-selected/item:*:scale-100 group-data-selected/item:*:opacity-100 group-data-selected/item:border-primary group-data-selected/item:bg-primary motion-reduce:transition-none motion-reduce:*:transition-none"

const isGroup = <T extends string>(entry: ComboOption<T> | ComboGroup<T>): entry is ComboGroup<T> => "options" in entry

function Item<T extends string>({ option, multi }: { option: ComboOption<T>; multi: boolean }) {
  return (
    <ComboboxItem
      value={option.value}
      label={option.label}
      keywords={option.keywords ? [...option.keywords] : undefined}
      disabled={option.disabled}
      className={cn("group/item", POPUP_ROW, !multi && "data-selected:bg-selected")}
    >
      {multi && (
        <span aria-hidden="true" className={BOX}>
          <Mark is="check" />
        </span>
      )}
      {option.icon && <Icon name={option.icon} size="sm" className="flex-none text-muted-foreground" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <ComboboxItemText className={cn("truncate", MATCH)} />
        {option.detail && (
          <span className="text-meta font-normal text-pretty text-subtle-foreground">{option.detail}</span>
        )}
      </span>
      {!multi && (
        <ComboboxItemIndicator className="flex-none text-title leading-none text-primary" aria-hidden="true">
          <Mark is="check" />
        </ComboboxItemIndicator>
      )}
    </ComboboxItem>
  )
}

export function Combobox<T extends string>(props: Shared<T> & (One<T> | Many<T>)) {
  const multi = props.values !== undefined
  const [frame, setFrame] = useState<HTMLElement | null>(null)
  const flat = props.options.flatMap((entry) => (isGroup(entry) ? entry.options : [entry]))
  const labelOf = (value: T) => flat.find((option) => option.value === value)?.label ?? value
  const placeholder = props.placeholder ?? "Search"
  const rest = {
    itemToLabel: labelOf,
    autoHighlight: true,
    disabled: props.disabled,
    required: props.required,
    name: props.name,
  } as const
  const body = (
    <>
      {multi ? (
        <ComboboxChips
          data-field-frame=""
          className={cn(
            TAGS_FRAME,
            FRAME,
            props.invalid && "border-destructive!",
            props.className ?? "w-64 w-narrow:w-full",
          )}
        >
          <ComboboxValue>
            {(state) =>
              (state.value as T[]).map((value, i) => (
                <ComboboxChip key={value} value={value} className={TAG}>
                  <span className="truncate" data-tip={state.labels[i]} data-tip-cut="">
                    {state.labels[i]}
                  </span>
                  <ComboboxChipRemove aria-label={`Remove ${state.labels[i]}`} className={TAG_REMOVE}>
                    <Icon name="close" size="xs" />
                  </ComboboxChipRemove>
                </ComboboxChip>
              ))
            }
          </ComboboxValue>
          <ComboboxInput
            data-opens=""
            className={cn(TAGS_INPUT, props.disabled && props.values.length > 0 && "hidden")}
            placeholder={props.values.length ? undefined : placeholder}
            aria-label={props.label}
            aria-invalid={props.invalid || undefined}
            spellCheck={false}
          />
        </ComboboxChips>
      ) : (
        <div
          ref={setFrame}
          data-field-frame=""
          className={cn(
            "flex min-w-0 items-stretch rounded-control",
            FRAME,
            FORM_HEIGHT,
            props.invalid && "border-destructive!",
            props.className ?? "w-56 w-narrow:w-full",
          )}
        >
          <ComboboxInput
            className="min-w-0 flex-1 border-0 bg-transparent py-1 pr-1 pl-3 font-sans text-meta text-foreground outline-none placeholder:text-subtle-foreground"
            placeholder={placeholder}
            aria-label={props.label}
            aria-invalid={props.invalid || undefined}
            spellCheck={false}
            onFocus={(e) => e.currentTarget.select()}
          />
          <ComboboxClear
            aria-label={props.clearLabel ?? "Clear"}
            className={`${SIDE} w-6 animate-fade-in motion-reduce:animate-none touch:w-9`}
          >
            <Icon name="close" size="xs" />
          </ComboboxClear>
          <ComboboxTrigger
            data-opens=""
            aria-label={props.openLabel ?? `Show ${props.label.toLowerCase()}`}
            className={`${SIDE} pr-3 pl-2 data-open:text-foreground touch:pl-3`}
          >
            <Chevron className="in-data-open:rotate-180" />
          </ComboboxTrigger>
        </div>
      )}
      <ComboboxContent
        anchor={frame}
        sideOffset={6}
        align="start"
        className={cn(
          POPUP,
          "p-0 max-h-[min(var(--available-height),320px)] w-max min-w-[max(var(--anchor-width),14rem)] max-w-[min(22rem,calc(100vw-16px))]",
        )}
      >
        {props.loading && (
          <output className={`${POPUP_EMPTY} flex items-center justify-center gap-2`}>
            <Dots />
            {props.loading === true ? "Loading" : props.loading}
          </output>
        )}
        <ComboboxEmpty className={cn(POPUP_EMPTY, props.loading ? "hidden!" : null)}>
          {props.empty ?? "Nothing matches."}
        </ComboboxEmpty>
        <ComboboxList className="flex min-h-0 flex-col gap-0.5 overflow-x-hidden overflow-y-auto scrollbar-thin p-edge-1 outline-none peer-data-empty/empty:hidden empty:hidden">
          {props.options.map((entry, i) =>
            isGroup(entry) ? (
              <Fragment key={entry.heading}>
                {i > 0 && <ComboboxSeparator className={POPUP_RULE} />}
                <ComboboxGroup className="flex flex-col gap-0.5">
                  <ComboboxGroupLabel className={POPUP_HEADING}>{entry.heading}</ComboboxGroupLabel>
                  {entry.options.map((option) => (
                    <Item key={option.value} option={option} multi={multi} />
                  ))}
                </ComboboxGroup>
              </Fragment>
            ) : (
              <Item key={entry.value} option={entry} multi={multi} />
            ),
          )}
        </ComboboxList>
      </ComboboxContent>
    </>
  )
  return multi ? (
    <Root<T, true>
      multiple
      value={[...props.values]}
      onValueChange={(next) => props.onChange(next as T[])}
      maxSelected={props.max}
      {...rest}
    >
      {body}
    </Root>
  ) : (
    <Root<T> value={props.value} onValueChange={(next) => props.onPick(next as T | null)} {...rest}>
      {body}
    </Root>
  )
}
