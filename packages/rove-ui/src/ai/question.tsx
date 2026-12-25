import { type ReactNode, useId, useState } from "react"
import { Button } from "../button"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { Icon } from "../icon"
import { Fold } from "../motion"
import { FIELD_FRAME } from "../recipes"
import { tickBox } from "../task-box"
import { AI_TINT } from "./copy-button"

export interface QuestionOption {
  readonly id: string
  readonly label: string
  readonly note?: string
}

export const QUESTION_CARD = "flex min-w-0 flex-col gap-3 rounded-panel bg-panel p-4 outline-hairline outline-border/60"
const OPTION =
  "group/option flex min-w-0 cursor-pointer items-start gap-3 rounded-item px-3 py-2 font-sans text-body text-foreground transition-colors duration-120 ease-out hover:bg-accent has-[:checked]:bg-selected has-[:focus-visible]:outline-1 has-[:focus-visible]:-outline-offset-1 has-[:focus-visible]:outline-ring has-[:disabled]:cursor-default has-[:disabled]:opacity-50 motion-reduce:transition-none touch:py-3"
const DIGIT =
  "grid size-5 flex-none place-items-center rounded-control bg-control font-mono text-[11px] leading-none text-subtle-foreground transition-colors duration-120 ease-out group-has-[:checked]/option:bg-primary group-has-[:checked]/option:text-primary-foreground motion-reduce:transition-none"
const ANSWERED =
  "flex min-h-8 min-w-0 items-center gap-2 font-sans text-body text-muted-foreground motion-safe:animate-fade-in"

export function Question({
  title,
  detail,
  options,
  multiple = false,
  answer,
  onAnswer,
  onSkip,
  other = true,
  otherLabel = "Something else",
  otherPlaceholder = "Type your own answer",
  submitLabel = "Answer",
  skipLabel = "Skip",
  answeredLabel = "You answered",
  busy = false,
  className,
}: {
  title: ReactNode
  detail?: ReactNode
  options: readonly QuestionOption[]
  multiple?: boolean
  answer?: string
  onAnswer: (answer: { readonly ids: readonly string[]; readonly text: string }) => void
  onSkip?: () => void
  other?: boolean
  otherLabel?: string
  otherPlaceholder?: string
  submitLabel?: string
  skipLabel?: string
  answeredLabel?: string
  busy?: boolean
  className?: string
}) {
  const head = useId()
  const group = useId()
  const [picked, setPicked] = useState<readonly string[]>([])
  const [own, setOwn] = useState("")
  const asking = answer === undefined
  const typed = own.trim()
  const send = (ids: readonly string[], text: string) => {
    const labels = options.filter((option) => ids.includes(option.id)).map((option) => option.label)
    onAnswer({ ids, text: [...labels, ...(text ? [text] : [])].join(", ") })
  }
  const toggle = (id: string) => {
    if (!multiple) {
      setPicked([id])
      send([id], "")
      return
    }
    setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id])
  }
  return (
    <section
      aria-labelledby={head}
      className={cn("flex min-w-0 flex-col", className)}
      data-question={asking ? "asking" : "answered"}
    >
      <Fold open={asking}>
        <form
          className={QUESTION_CARD}
          onSubmit={(e) => {
            e.preventDefault()
            if (picked.length || typed) send(multiple ? picked : [], typed)
          }}
          onKeyDown={(e) => {
            if (e.target instanceof HTMLInputElement && e.target.type === "text") return
            const option = /^[1-9]$/.test(e.key) ? options[Number(e.key) - 1] : undefined
            if (!option || busy || e.metaKey || e.ctrlKey || e.altKey) return
            e.preventDefault()
            toggle(option.id)
          }}
        >
          <div className="flex min-w-0 items-start gap-3">
            <span
              className={`grid size-8 flex-none place-items-center rounded-full bg-primary-soft ${AI_TINT.primary}`}
              aria-hidden="true"
            >
              <Icon name="question-mark" size="md" />
            </span>
            <span className="flex min-h-8 min-w-0 flex-col justify-center gap-0.5">
              <span id={head} className="font-sans text-title font-semibold text-foreground wrap-anywhere">
                {title}
              </span>
              {detail && <span className="font-sans text-meta text-muted-foreground wrap-anywhere">{detail}</span>}
            </span>
          </div>
          <fieldset className="m-0 flex min-w-0 flex-col gap-0.5 border-none p-0" disabled={busy}>
            <legend className="sr-only">{title}</legend>
            {options.map((option, i) => (
              <label key={option.id} className={OPTION}>
                <input
                  type={multiple ? "checkbox" : "radio"}
                  name={group}
                  className="sr-only"
                  checked={picked.includes(option.id)}
                  onChange={() => toggle(option.id)}
                />
                <span className="flex h-5 w-5 flex-none items-center justify-center" aria-hidden="true">
                  {multiple ? (
                    <span className={tickBox(picked.includes(option.id))}>
                      <Mark is="check" />
                    </span>
                  ) : (
                    i < 9 && <span className={DIGIT}>{i + 1}</span>
                  )}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="leading-5 font-medium wrap-anywhere">{option.label}</span>
                  {option.note && <span className="text-meta text-muted-foreground wrap-anywhere">{option.note}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          {(other || multiple || onSkip) && (
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
              {other && (
                <input
                  type="text"
                  aria-label={otherLabel}
                  placeholder={otherPlaceholder}
                  value={own}
                  disabled={busy}
                  onChange={(e) => setOwn(e.target.value)}
                  className={cn(
                    FIELD_FRAME,
                    "min-h-8 min-w-40 flex-1 px-3 font-sans text-body transition-[background-color,border-color] duration-120 ease-out focus:border-ring focus:bg-panel motion-reduce:transition-none touch:min-h-11 touch:text-display",
                  )}
                />
              )}
              {onSkip && (
                <Button size="lg" disabled={busy} onClick={onSkip}>
                  {skipLabel}
                </Button>
              )}
              {(other || multiple) && (
                <Button
                  size="lg"
                  type="submit"
                  tone="primary"
                  disabled={busy || !(typed || (multiple && picked.length))}
                >
                  {submitLabel}
                </Button>
              )}
            </div>
          )}
        </form>
      </Fold>
      <output>
        {!asking && (
          <span className={ANSWERED}>
            <span
              className={`grid size-4 flex-none place-items-center rounded-full bg-[color-mix(in_oklab,var(--success)_14%,var(--panel))] text-[10px] motion-safe:animate-pop ${AI_TINT.success}`}
              aria-hidden="true"
            >
              <Mark is="check" />
            </span>
            <span className="flex-none font-medium text-foreground">{answeredLabel}</span>
            <span className="min-w-0 truncate" title={answer}>
              {answer}
            </span>
          </span>
        )}
      </output>
    </section>
  )
}
