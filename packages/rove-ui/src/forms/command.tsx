import { bindLayer, keepFocus } from "@ui-sdk/core"
import {
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemText,
  CommandList,
  CommandSeparator,
  CommandShortcut,
  Command as Root,
} from "@ui-sdk/react/command"
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { cn } from "../cn"
import { useOverlayLayer } from "../dialog-parts/layer"
import { Dots } from "../dots"
import { Icon, type IconName } from "../icon"
import { MATCH, POPUP_EMPTY, POPUP_HEADING, POPUP_ROW, POPUP_RULE } from "./popup"

export interface CommandEntry {
  readonly value: string
  readonly label: string
  readonly icon?: IconName
  readonly note?: string
  readonly shortcut?: string
  readonly keywords?: readonly string[]
  readonly danger?: boolean
  readonly disabled?: boolean
}
export interface CommandSection {
  readonly heading: string
  readonly items: readonly CommandEntry[]
}

const KEY =
  "grid h-5 min-w-5 flex-none place-items-center rounded-[calc(var(--radius-item)/2)] bg-control font-sans text-[11px] in-data-highlighted:bg-raised in-data-highlighted:shadow-knob leading-none font-medium text-muted-foreground"
const SCRIM =
  "fixed inset-0 z-20 grid justify-items-center [align-items:start] bg-(--scrim) px-4 pt-[14vh] motion-safe:animate-fade-in short:pt-3"
const PANEL =
  "static m-0 flex p-0 text-inherit max-h-[min(460px,calc(100dvh-28vh))] w-[min(560px,100%)] flex-col overflow-hidden rounded-overlay border-hairline border-border bg-popover shadow-dialog outline-none motion-safe:animate-rise-in short:max-h-[calc(100dvh-24px)]"

function Keys({ children }: { children: string }) {
  const text = children.replace(/[\p{Cf}\s]/gu, "")
  const keys = text.length > 1 && text.includes("+") ? text.split("+").filter(Boolean) : [...text]
  return (
    <span className="flex items-center gap-0.5">
      {keys.map((key, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the keys of one shortcut never reorder
        <kbd key={i} className={`${KEY} ${key.length > 1 ? "px-2" : "px-1"}`}>
          {key}
        </kbd>
      ))}
    </span>
  )
}

export function CommandMenu(props: {
  label: string
  sections: readonly CommandSection[]
  onRun: (value: string) => unknown
  onType?: (text: string) => void
  loading?: boolean
  placeholder?: string
  empty?: ReactNode
  foot?: ReactNode
  autoFocus?: boolean
  className?: string
}) {
  return (
    <Root
      onAction={(value) => props.onRun(value)}
      filter={props.onType ? false : "fuzzy"}
      onQueryChange={props.onType}
      status={props.loading ? "loading" : undefined}
      autoHighlight
      loop
      className={cn("flex min-h-0 w-full min-w-0 flex-col font-sans", props.className)}
    >
      <div className="flex flex-none items-center gap-2 border-b-hairline border-b-border px-4">
        <Icon name="search" size="md" className="flex-none text-subtle-foreground" />
        <CommandInput
          aria-label={props.label}
          placeholder={props.placeholder ?? "Type a command or search"}
          autoFocus={props.autoFocus}
          spellCheck={false}
          className="h-12 min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-title text-foreground outline-none placeholder:text-subtle-foreground"
        />
        {props.loading && (
          <span className="flex-none text-subtle-foreground">
            <Dots />
          </span>
        )}
      </div>
      <CommandEmpty className={cn(POPUP_EMPTY, props.loading ? "hidden!" : null)}>
        {props.empty ?? "No command matches."}
      </CommandEmpty>
      <CommandList className="flex min-h-0 flex-col gap-0.5 overflow-x-hidden overflow-y-auto scrollbar-quiet p-edge-1 outline-none peer-data-empty/empty:hidden empty:hidden">
        {props.sections.map((section, i) => (
          <Fragment key={section.heading}>
            {i > 0 && <CommandSeparator className={POPUP_RULE} />}
            <CommandGroup className="flex flex-col gap-0.5">
              <CommandGroupLabel className={POPUP_HEADING}>{section.heading}</CommandGroupLabel>
              {section.items.map((item) => (
                <CommandItem
                  key={item.value}
                  value={item.value}
                  label={item.label}
                  keywords={item.keywords ? [...item.keywords] : undefined}
                  shortcut={item.shortcut}
                  disabled={item.disabled}
                  className={cn(
                    "group/cmd",
                    POPUP_ROW,
                    "data-pending:opacity-60",
                    item.danger && "text-[color-mix(in_oklab,var(--destructive)_85%,var(--foreground))]!",
                  )}
                >
                  {item.icon && (
                    <Icon
                      name={item.icon}
                      size="md"
                      className={cn(
                        "flex-none transition-colors duration-120 ease-out motion-reduce:transition-none",
                        item.danger ? "" : "text-subtle-foreground group-data-highlighted/cmd:text-foreground",
                      )}
                    />
                  )}
                  <CommandItemText className={cn("min-w-0 truncate", MATCH)} />
                  {item.note && (
                    <span
                      className="min-w-0 truncate text-meta font-normal text-subtle-foreground"
                      data-tip={item.note}
                      data-tip-cut=""
                    >
                      {item.note}
                    </span>
                  )}
                  {item.shortcut && (
                    <CommandShortcut className="ml-auto flex-none pl-3" aria-hidden="true">
                      {(state) => <Keys>{state.text}</Keys>}
                    </CommandShortcut>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </Fragment>
        ))}
      </CommandList>
      <div className="flex flex-none items-center gap-3 border-t-hairline border-t-border px-4 py-2 text-meta text-subtle-foreground touch:hidden">
        {props.foot ?? (
          <>
            <span className="flex items-center gap-1">
              <span className="flex gap-0.5">
                <kbd className={`${KEY} px-1`}>↑</kbd>
                <kbd className={`${KEY} px-1`}>↓</kbd>
              </span>
              Move
            </span>
            <span className="flex items-center gap-1">
              <kbd className={`${KEY} px-1`}>↵</kbd>
              Run
            </span>
            <span className="ml-auto flex items-center gap-1">
              <kbd className={`${KEY} px-2`}>esc</kbd>
              Close
            </span>
          </>
        )}
      </div>
    </Root>
  )
}

type PaletteProps = { onClose: () => void } & Omit<Parameters<typeof CommandMenu>[0], "autoFocus" | "className">

function Layer({ onClose, onRun, ...menu }: PaletteProps) {
  const panel = useRef<HTMLDialogElement>(null)
  const scrim = useRef<HTMLDivElement>(null)
  useOverlayLayer(scrim)
  const close = useRef(onClose)
  close.current = onClose
  const [opener] = useState(() => document.activeElement)
  useEffect(() => {
    const el = panel.current
    if (!el) return
    const unbind = bindLayer(el, { modal: true, onDismiss: () => close.current() })
    return () => {
      unbind()
      if (opener instanceof HTMLElement) keepFocus(() => opener)
    }
  }, [opener])
  return createPortal(
    <div ref={scrim} className={SCRIM}>
      <dialog ref={panel} open aria-modal="true" aria-label={menu.label} tabIndex={-1} className={PANEL}>
        <CommandMenu
          {...menu}
          autoFocus
          onRun={(value) => {
            onClose()
            return onRun(value)
          }}
        />
      </dialog>
    </div>,
    document.body,
  )
}

export function CommandPalette({ open, ...rest }: { open: boolean } & PaletteProps) {
  return open ? <Layer {...rest} /> : null
}

export function useCommandKey(toggle: () => void, key = "k"): void {
  const run = useRef(toggle)
  run.current = toggle
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== key) return
      e.preventDefault()
      run.current()
    }
    window.addEventListener("keydown", down)
    return () => window.removeEventListener("keydown", down)
  }, [key])
}
