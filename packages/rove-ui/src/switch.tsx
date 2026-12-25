import type { ButtonHTMLAttributes } from "react"
import { PRESS } from "./motion"

const TRACK =
  "group relative h-5 w-8.5 flex-none cursor-pointer justify-self-center rounded-control bg-border-strong/45 transition-colors duration-180 ease-out not-disabled:hover:bg-border-strong/60 aria-checked:bg-primary not-disabled:aria-checked:hover:bg-[color-mix(in_oklab,var(--primary)_88%,var(--foreground))] focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-45 motion-reduce:transition-none touch:after:absolute touch:after:content-[''] touch:after:-inset-x-2 touch:after:-inset-y-3"
const KNOB =
  "absolute top-0.5 left-0.5 h-4 w-4 rounded-control bg-[white] shadow-knob transition-[translate,width] duration-180 ease-snap group-aria-checked:translate-x-3.5 group-aria-checked:bg-[oklch(from_var(--primary)_clamp(0.2,(0.85-l)*99,1)_0_0)] motion-safe:group-data-press:w-5 motion-safe:group-data-press:group-aria-checked:translate-x-2.5 motion-reduce:transition-none"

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
