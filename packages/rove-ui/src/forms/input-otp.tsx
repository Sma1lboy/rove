import { OTPInput, OTPInputGroup, OTPInputSeparator, OTPInputSlot } from "@ui-sdk/react/otp-input"
import { Fragment } from "react"
import { cn } from "../cn"

const SLOT =
  "relative grid h-11 w-9 min-w-0 place-items-center rounded-item border-hairline border-transparent bg-control font-mono text-[20px] leading-none font-medium text-foreground tabular-nums transition-[background-color,border-color,scale] duration-120 ease-out data-active:border-ring data-active:bg-panel motion-safe:data-active:scale-105 data-fake-caret:after:h-5 data-fake-caret:after:w-px data-fake-caret:after:animate-mark-pulse data-fake-caret:after:bg-foreground motion-reduce:transition-none touch:h-12 touch:w-10"
const BAD = "border-destructive! bg-[color-mix(in_oklab,var(--destructive)_8%,var(--panel))]"
const GOOD =
  "bg-[color-mix(in_oklab,var(--success)_14%,var(--panel))] text-[color-mix(in_oklab,var(--success)_85%,var(--foreground))]"

export function InputOtp(props: {
  label: string
  value: string
  onChange: (next: string) => void
  onComplete?: (code: string) => void
  length?: number
  groups?: number
  pattern?: "digits" | "letters" | "alphanumeric"
  state?: "idle" | "invalid" | "valid" | "busy"
  mask?: boolean
  disabled?: boolean
  autoFocus?: boolean
  name?: string
}) {
  const length = props.length ?? 6
  const per = Math.ceil(length / (props.groups ?? (length > 4 ? 2 : 1)))
  const runs = Array.from({ length: Math.ceil(length / per) }, (_, run) =>
    Array.from({ length: Math.min(per, length - run * per) }, (_, i) => run * per + i),
  )
  const pattern = props.pattern ?? "digits"
  return (
    <OTPInput
      aria-label={props.label}
      aria-invalid={props.state === "invalid" || undefined}
      aria-busy={props.state === "busy" || undefined}
      value={props.value}
      onValueChange={(next) => props.onChange(pattern === "digits" ? next : next.toUpperCase())}
      onValueCommit={(code) => props.onComplete?.(code)}
      maxLength={length}
      pattern={pattern}
      inputMode={pattern === "digits" ? "numeric" : "text"}
      disabled={props.disabled || props.state === "busy"}
      autoFocus={props.autoFocus}
      name={props.name}
      className="relative inline-flex w-fit max-w-full items-center gap-2.5 data-disabled:opacity-50"
    >
      {runs.map((run, i) => (
        <Fragment key={run[0]}>
          {i > 0 && <OTPInputSeparator className="h-0.5 w-2 flex-none rounded-control bg-border-strong/50" />}
          <OTPInputGroup className="flex min-w-0 items-center gap-1.5">
            {run.map((index) => (
              <OTPInputSlot
                key={index}
                index={index}
                className={cn(SLOT, props.state === "invalid" && BAD, props.state === "valid" && GOOD)}
              >
                {props.mask ? (state) => (state.char ? "•" : null) : undefined}
              </OTPInputSlot>
            ))}
          </OTPInputGroup>
        </Fragment>
      ))}
    </OTPInput>
  )
}
