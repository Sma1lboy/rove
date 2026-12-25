import type { ReactNode } from "react"
import { cn } from "../cn"
import { Mark } from "../glyph"

export interface Step {
  readonly label: string
  readonly note?: ReactNode
  readonly error?: boolean
}

const LAYOUT = {
  across: {
    list: "flex-row",
    step: "flex-1 flex-col gap-2 last:max-w-[40%] last:flex-none",
    head: "flex-row items-center gap-2",
    line: "mr-2 h-0.5 min-w-4 flex-1",
    fill: "bg-[length:0%_100%]",
    text: "pr-4",
  },
  down: {
    list: "flex-col",
    step: "flex-row gap-3",
    head: "flex-col items-center gap-1.5",
    line: "mb-1.5 min-h-4 w-0.5 flex-1",
    fill: "bg-[length:100%_0%]",
    text: "min-h-6 pt-[0.1875rem] pb-5 group-last/step:pb-0",
  },
  fit: {
    list: "flex-row w-narrow:flex-col",
    step: "flex-1 flex-col gap-2 last:max-w-[40%] last:flex-none w-narrow:max-w-none w-narrow:flex-none w-narrow:flex-row w-narrow:gap-3",
    head: "flex-row items-center gap-2 w-narrow:flex-col w-narrow:gap-1.5",
    line: "mr-2 h-0.5 min-w-4 flex-1 w-narrow:mr-0 w-narrow:mb-1.5 w-narrow:h-auto w-narrow:min-h-4 w-narrow:w-0.5 w-narrow:min-w-0",
    fill: "bg-[length:0%_100%] w-narrow:bg-[length:100%_0%]",
    text: "pr-4 w-narrow:min-h-6 w-narrow:pt-[0.1875rem] w-narrow:pr-0 w-narrow:pb-5 w-narrow:group-last/step:pb-0",
  },
} as const

const MARK =
  "grid size-6 flex-none place-items-center rounded-control font-sans text-meta leading-none font-semibold tabular-nums transition-[color,background-color] duration-180 ease-out motion-reduce:transition-none"
const STATE = {
  done: "bg-[color-mix(in_oklab,var(--primary)_16%,var(--panel))] text-primary",
  current: "bg-primary text-primary-foreground",
  todo: "bg-control text-subtle-foreground",
  error:
    "bg-[color-mix(in_oklab,var(--destructive)_14%,var(--panel))] text-destructive outline-[1.5px] -outline-offset-[1.5px] outline-destructive",
} as const

export function Stepper({
  steps,
  current,
  label,
  layout = "fit",
  onStep,
  className,
}: {
  steps: readonly Step[]
  current: number
  label: string
  layout?: keyof typeof LAYOUT
  onStep?: (index: number) => void
  className?: string
}) {
  const look = LAYOUT[layout]
  return (
    <ol
      aria-label={label}
      className={cn("m-0 flex w-full min-w-0 list-none p-0 font-sans text-body", look.list, className)}
    >
      {steps.map((step, i) => {
        const state = step.error ? "error" : i < current ? "done" : i === current ? "current" : "todo"
        const back = onStep && i < current
        const mark = (
          <span className={cn(MARK, STATE[state])}>
            {state === "done" ? (
              <Mark is="check" className="motion-safe:animate-pop" />
            ) : state === "error" ? (
              <Mark is="x" />
            ) : (
              i + 1
            )}
          </span>
        )
        return (
          <li
            key={step.label}
            aria-current={i === current ? "step" : undefined}
            className={cn("group/step flex min-w-0", look.step)}
          >
            <span className={cn("flex flex-none", look.head)}>
              {back ? (
                <button
                  type="button"
                  aria-label={`Back to ${step.label}`}
                  className="relative cursor-pointer rounded-control transition-[scale] duration-120 ease-out active:scale-92 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none motion-reduce:active:scale-none touch:after:absolute touch:after:-inset-2.5 touch:after:content-['']"
                  onClick={() => onStep?.(i)}
                >
                  {mark}
                </button>
              ) : (
                mark
              )}
              {i < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "rounded-control bg-control bg-[linear-gradient(var(--primary),var(--primary))] bg-no-repeat transition-[background-size] duration-300 ease-snap motion-reduce:transition-none",
                    look.line,
                    i < current ? "bg-[length:100%_100%]" : look.fill,
                  )}
                />
              )}
            </span>
            <span className={cn("flex min-w-0 flex-col gap-0.5", look.text)}>
              <span
                className={cn(
                  "font-medium wrap-anywhere transition-colors duration-180 ease-out motion-reduce:transition-none",
                  state === "todo"
                    ? "text-subtle-foreground"
                    : state === "error"
                      ? "text-destructive"
                      : "text-foreground",
                )}
              >
                {step.label}
              </span>
              {step.note && (
                <span className="text-meta leading-body wrap-anywhere text-muted-foreground">{step.note}</span>
              )}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
