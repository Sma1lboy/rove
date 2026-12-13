import { type CSSProperties, useLayoutEffect, useRef, useState } from "react"
import { cn } from "./cn.ts"

export function Segmented<T extends string | number>({
  label,
  value,
  picks,
  onPick,
}: {
  label: string
  value: T
  picks: readonly { readonly value: T; readonly label: string }[]
  onPick: (next: T) => void
}) {
  const box = useRef<HTMLFieldSetElement>(null)
  const [thumb, setThumb] = useState<CSSProperties>()
  // biome-ignore lint/correctness/useExhaustiveDependencies: the picked value is what moves the thumb
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const place = () => {
      const on = el.querySelector<HTMLElement>('[aria-pressed="true"]')
      setThumb(
        on ? { left: on.offsetLeft, top: on.offsetTop, width: on.offsetWidth, height: on.offsetHeight } : undefined,
      )
    }
    place()
    if (typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(place)
    watch.observe(el)
    return () => watch.disconnect()
  }, [value])
  return (
    <fieldset
      ref={box}
      aria-label={label}
      className="relative m-0 inline-flex min-w-0 flex-wrap gap-0.5 rounded-sm border-hairline border-border bg-secondary p-0.5"
    >
      {thumb && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute rounded-xs bg-selected transition-[left,top,width,height] duration-180 ease-snap motion-reduce:transition-none"
          style={thumb}
        />
      )}
      {picks.map((pick) => {
        const on = pick.value === value
        return (
          <button
            type="button"
            key={pick.value}
            aria-pressed={on}
            className={cn(
              "relative flex-1 rounded-xs px-2.5 py-1 text-center font-sans text-meta whitespace-nowrap transition-colors duration-150 min-h-6.5 touch:min-h-10 w-narrow:min-h-10",
              "active:scale-97 motion-reduce:active:scale-none",
              "focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-ring",
              on
                ? thumb
                  ? "text-foreground"
                  : "bg-selected text-foreground"
                : "text-muted-foreground hover:bg-accent",
            )}
            onClick={() => !on && onPick(pick.value)}
          >
            {pick.label}
          </button>
        )
      })}
    </fieldset>
  )
}
