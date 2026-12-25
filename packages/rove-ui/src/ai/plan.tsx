import { type ReactNode, useId, useState } from "react"
import { AgentGlyph } from "../agent-status"
import { Chevron } from "../chevron"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { Fold } from "../motion"
import { tickBox } from "../task-box"
import { AI_FOCUS } from "./copy-button"

export type PlanState = "todo" | "doing" | "done" | "skipped"
export interface PlanItem {
  readonly id: string
  readonly text: string
  readonly state: PlanState
  readonly note?: string
  readonly duration?: string
}

export const PLAN_CARD = "rounded-panel bg-panel p-4"
const ROW =
  "group/step -mx-2 flex min-h-8 min-w-0 items-start gap-2 rounded-item px-2 py-1 font-sans text-body leading-[1.4] touch:min-h-11 touch:py-3"
const PICKABLE =
  "cursor-pointer transition-colors duration-120 ease-out hover:bg-accent has-[:focus-visible]:outline-1 has-[:focus-visible]:-outline-offset-1 has-[:focus-visible]:outline-ring motion-reduce:transition-none"
const STRIKE =
  "bg-[linear-gradient(currentColor,currentColor)] bg-[position:0_55%] bg-no-repeat transition-[background-size,color] duration-300 ease-snap motion-reduce:transition-none"
const LEAD = "mt-px grid size-4 flex-none place-items-center"

function Lead({ state }: { state: PlanState }) {
  if (state === "doing") return <AgentGlyph state="thinking" className="mt-px text-primary" />
  if (state === "skipped")
    return (
      <span className={cn(LEAD, "text-subtle-foreground")} aria-hidden="true">
        <Mark is="minus" />
      </span>
    )
  return (
    <span className={cn("mt-px", tickBox(state === "done"))} aria-hidden="true">
      <Mark is="check" />
    </span>
  )
}

function Words({ item }: { item: PlanItem }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="min-w-0 wrap-anywhere">
        <span
          className={cn(
            item.state === "doing"
              ? "font-medium text-foreground"
              : cn(STRIKE, item.state === "done" ? "bg-[length:100%_1px] text-muted-foreground" : "bg-[length:0%_1px]"),
            item.state === "skipped" && "text-subtle-foreground",
            item.state === "todo" && "text-foreground",
          )}
        >
          {item.text}
        </span>
      </span>
      {item.note && <span className="pb-1 text-meta text-subtle-foreground wrap-anywhere">{item.note}</span>}
    </span>
  )
}

function Took({ item }: { item: PlanItem }) {
  if (!item.duration) return null
  return (
    <span className="flex-none pt-px font-sans text-meta text-subtle-foreground tabular-nums">{item.duration}</span>
  )
}

export function Plan({
  title = "Plan",
  titleTip,
  description,
  footer,
  items,
  onToggle,
  open: held,
  defaultOpen = true,
  onOpenChange,
  card = false,
  countLabel = (done, total) => `${done} of ${total}`,
  stateLabel = { todo: "to do", doing: "in progress", done: "done", skipped: "skipped" },
  emptyLabel = "No steps yet",
  trailing,
  className,
}: {
  title?: ReactNode
  titleTip?: string
  description?: ReactNode
  footer?: ReactNode
  items: readonly PlanItem[]
  onToggle?: (id: string, done: boolean) => void
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  card?: boolean
  countLabel?: (done: number, total: number) => string
  stateLabel?: Readonly<Record<PlanState, string>>
  emptyLabel?: string
  trailing?: ReactNode
  className?: string
}) {
  const [own, setOwn] = useState(defaultOpen)
  const open = held ?? own
  const body = useId()
  const counted = items.filter((item) => item.state !== "skipped")
  const done = counted.filter((item) => item.state === "done").length
  const share = counted.length ? done / counted.length : 0
  return (
    <section className={cn("flex min-w-0 flex-col", card && PLAN_CARD, className)} data-plan="">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          className={`group/plan -mx-2 flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-item border-none bg-transparent px-2 py-1 text-left font-sans text-body transition-colors duration-120 ease-out hover:bg-accent motion-reduce:transition-none touch:min-h-11 ${AI_FOCUS} focus-visible:-outline-offset-1!`}
          aria-expanded={open}
          aria-controls={body}
          onClick={() => {
            setOwn(!open)
            onOpenChange?.(!open)
          }}
        >
          <span
            className="line-clamp-2 min-w-0 font-semibold text-foreground"
            data-tip={titleTip ?? (typeof title === "string" ? title : undefined)}
            data-tip-cut=""
          >
            {title}
          </span>
          {counted.length > 0 && (
            <span className="flex-none text-meta text-subtle-foreground tabular-nums">
              {countLabel(done, counted.length)}
            </span>
          )}
          <Chevron className={cn("ml-auto text-subtle-foreground", open ? "" : "-rotate-90")} />
        </button>
        {trailing}
      </div>
      {description && <p className="m-0 pb-1 font-sans text-meta text-subtle-foreground">{description}</p>}
      {counted.length > 0 && (
        <div aria-hidden="true" className="mt-1 h-1 overflow-hidden rounded-full bg-control">
          <div
            className={cn(
              "h-full origin-left rounded-full transition-[scale,background-color] duration-300 ease-snap motion-reduce:transition-none",
              share === 1 ? "bg-success" : "bg-primary",
            )}
            style={{ scale: `${share} 1` }}
          />
        </div>
      )}
      <Fold open={open} className="-mx-2">
        <div id={body} className="px-2 pt-2">
          {items.length === 0 ? (
            <p className="m-0 py-2 font-sans text-body text-subtle-foreground">{emptyLabel}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col p-0">
              {items.map((item) => {
                const pick = onToggle && (item.state === "todo" || item.state === "done")
                return (
                  <li key={item.id} data-step={item.state} aria-current={item.state === "doing" ? "step" : undefined}>
                    {pick ? (
                      <label className={cn(ROW, PICKABLE)}>
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={item.state === "done"}
                          onChange={(e) => onToggle(item.id, e.target.checked)}
                        />
                        <Lead state={item.state} />
                        <Words item={item} />
                        <Took item={item} />
                      </label>
                    ) : (
                      <div className={cn(ROW, item.state === "doing" && "bg-control/60")}>
                        <Lead state={item.state} />
                        <Words item={item} />
                        <Took item={item} />
                        <span className="sr-only">{stateLabel[item.state]}</span>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </Fold>
      {footer && <div className="flex min-w-0 flex-wrap justify-end gap-2 pt-3">{footer}</div>}
    </section>
  )
}
