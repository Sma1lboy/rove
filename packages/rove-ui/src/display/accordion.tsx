import {
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  Accordion as AccordionRoot,
  AccordionTrigger,
} from "@ui-sdk/react/accordion"
import { CollapsiblePanel, Collapsible as CollapsibleRoot, CollapsibleTrigger } from "@ui-sdk/react/collapsible"
import type { ReactNode } from "react"
import { Chevron } from "../chevron"
import { cn } from "../cn"

const FOLD_ROW =
  "group/fold flex w-full cursor-pointer items-center rounded-item px-3 text-left font-sans text-body font-medium text-foreground transition-[color,background-color] duration-120 ease-out hover:bg-accent focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring data-disabled:cursor-default data-disabled:opacity-50 data-disabled:hover:bg-transparent motion-reduce:transition-none touch:min-h-11 [&>svg]:flex-none"
export const FOLD_TRIGGER = `${FOLD_ROW} min-h-10 gap-2 py-2`
const PANEL =
  "overflow-hidden transition-[height,opacity] duration-220 ease-snap data-ending-style:h-0 data-ending-style:opacity-0 data-starting-style:h-0 data-starting-style:opacity-0 motion-reduce:transition-none"
const BODY = "px-3 pt-0.5 pb-3 font-sans text-body leading-body wrap-anywhere text-muted-foreground"
const TURN = "text-subtle-foreground group-hover/fold:text-foreground group-data-open/fold:rotate-0"

export interface AccordionEntry<Id extends string = string> {
  readonly id: Id
  readonly title: ReactNode
  readonly note?: ReactNode
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly content: ReactNode
}

export function Accordion<Id extends string>({
  items,
  value,
  defaultValue,
  onChange,
  multiple,
  className,
}: {
  items: readonly AccordionEntry<Id>[]
  value?: readonly Id[]
  defaultValue?: readonly Id[]
  onChange?: (open: Id[]) => void
  multiple?: boolean
  className?: string
}) {
  return (
    <AccordionRoot
      value={value ? [...value] : undefined}
      defaultValue={defaultValue ? [...defaultValue] : undefined}
      onValueChange={(next) => onChange?.(next as Id[])}
      multiple={multiple}
      className={cn("flex w-full min-w-0 flex-col gap-1", className)}
    >
      {items.map((item) => (
        <AccordionItem
          key={item.id}
          value={item.id}
          disabled={item.disabled}
          className="relative flex min-w-0 flex-col not-first:before:absolute not-first:before:inset-x-2.5 not-first:before:-top-0.5 not-first:before:h-(--hairline) not-first:before:bg-border/60"
        >
          <AccordionHeader className="m-0">
            <AccordionTrigger className={FOLD_TRIGGER}>
              {item.icon}
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="wrap-anywhere">{item.title}</span>
                {item.note && <span className="text-meta font-normal text-muted-foreground">{item.note}</span>}
              </span>
              <Chevron right className={TURN} />
            </AccordionTrigger>
          </AccordionHeader>
          <AccordionPanel className={cn(PANEL, "h-(--accordion-panel-height)")}>
            <div className={cn(BODY, item.icon ? "pl-9" : undefined)}>{item.content}</div>
          </AccordionPanel>
        </AccordionItem>
      ))}
    </AccordionRoot>
  )
}

export function Collapsible({
  title,
  trailing,
  open,
  defaultOpen,
  onOpenChange,
  disabled,
  className,
  children,
}: {
  title: ReactNode
  trailing?: ReactNode
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  disabled?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <CollapsibleRoot
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={(next) => onOpenChange?.(next)}
      disabled={disabled}
      className={cn("flex w-full min-w-0 flex-col", className)}
    >
      <CollapsibleTrigger className={cn(FOLD_ROW, "min-h-8 gap-2 py-1")}>
        <Chevron right className={TURN} />
        <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
        {trailing}
      </CollapsibleTrigger>
      <CollapsiblePanel className={cn(PANEL, "h-(--collapsible-panel-height)")}>
        <div className={cn(BODY, "pl-7")}>{children}</div>
      </CollapsiblePanel>
    </CollapsibleRoot>
  )
}
