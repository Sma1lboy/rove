import { type ButtonHTMLAttributes, useRef, useState } from "react"
import { PRESS } from "./motion"

const TRACK =
  "group relative h-5 w-9 flex-none cursor-pointer justify-self-center rounded-full bg-border-strong/45 transition-colors duration-180 ease-out not-disabled:hover:bg-border-strong/60 aria-checked:bg-primary not-disabled:aria-checked:hover:bg-[color-mix(in_oklab,var(--primary)_88%,var(--foreground))] focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-45 motion-reduce:transition-none touch:after:absolute touch:after:content-[''] touch:after:-inset-x-2 touch:after:-inset-y-3"
const KNOB =
  "absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-[white] shadow-knob transition-[translate,width] duration-180 ease-snap group-aria-checked:translate-x-4 group-aria-checked:bg-[oklch(from_var(--primary)_clamp(0.2,(0.85-l)*99,1)_0_0)] motion-safe:group-data-press:w-5 motion-safe:group-data-press:group-aria-checked:translate-x-3 motion-reduce:transition-none"

export type Flip = (next: boolean) => unknown

export function useFlip(on: boolean, send?: Flip): [shown: boolean, flip: () => void] {
  const [want, setWant] = useState<boolean>()
  const wanted = useRef<boolean>(undefined)
  const latest = useRef(send)
  latest.current = send
  const follow = async (first: boolean, reply: unknown) => {
    let sent = first
    try {
      await reply
      while (wanted.current !== undefined && wanted.current !== sent) {
        sent = wanted.current
        await latest.current?.(sent)
      }
    } catch {
    } finally {
      wanted.current = undefined
      setWant(undefined)
    }
  }
  const flip = () => {
    const next = !(wanted.current ?? on)
    if (wanted.current === undefined) {
      const reply = latest.current?.(next)
      if (!(reply instanceof Promise)) return
      void follow(next, reply)
    }
    wanted.current = next
    setWant(next)
  }
  return [want ?? on, flip]
}

export function Switch({
  on,
  onFlip,
  onClick,
  ...rest
}: { on: boolean; onFlip?: Flip } & Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "type" | "role" | "className" | "aria-checked"
>) {
  const [shown, flip] = useFlip(on, onFlip)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={shown}
      className={TRACK}
      {...PRESS}
      {...rest}
      onClick={onFlip ? flip : onClick}
    >
      <span className={KNOB} />
    </button>
  )
}
