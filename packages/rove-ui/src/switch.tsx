import type { ButtonHTMLAttributes } from "react"
import { PRESS } from "./motion"

const TRACK =
  "group relative h-4.5 w-7.5 flex-none justify-self-center rounded-full border-hairline border-border bg-secondary transition-[background,border-color] duration-120 ease-[ease] aria-checked:border-primary aria-checked:bg-primary motion-reduce:transition-none touch:after:absolute touch:after:content-[''] touch:after:-inset-x-2 touch:after:-inset-y-3.5"
const KNOB =
  "absolute top-0.5 left-0.5 size-3 rounded-full bg-muted-foreground transition-[transform,background] duration-120 ease-[ease] group-aria-checked:[transform:translateX(12px)] group-aria-checked:bg-background motion-reduce:transition-none after:absolute after:inset-0 after:rounded-full after:bg-inherit after:transition-transform after:duration-120 after:ease-out motion-safe:group-data-press:after:translate-x-1 motion-safe:group-data-press:group-aria-checked:after:-translate-x-1 motion-reduce:after:transition-none before:absolute before:inset-0 before:rounded-full before:bg-inherit before:transition-transform before:duration-120 before:ease-out motion-safe:group-data-press:before:translate-x-0.5 motion-safe:group-data-press:group-aria-checked:before:-translate-x-0.5 motion-reduce:before:transition-none"

export function Switch({
  on,
  ...rest
}: { on: boolean } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "role" | "className" | "aria-checked">) {
  return (
    <button type="button" role="switch" aria-checked={on} className={TRACK} {...PRESS} {...rest}>
      <span className={KNOB} />
    </button>
  )
}
