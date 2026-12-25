import { Mark } from "./glyph"

export const tickBox = (on: boolean): string =>
  `grid size-4 flex-none place-items-center rounded-[min(var(--radius-xs),var(--radius-item))] border-hairline transition-[background-color,border-color] duration-120 ease-out *:size-2.75 *:transition-[scale,opacity] *:duration-150 *:ease-snap motion-reduce:transition-none motion-reduce:*:transition-none ${on ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-panel text-primary-foreground *:scale-50 *:opacity-0"}`

export function TaskBox({ done, label }: { done: boolean; label?: string }) {
  return (
    <span
      role="img"
      aria-label={label ?? (done ? "done" : "not done")}
      className={`mr-2 -ml-5 inline-grid! -translate-y-px align-middle ${tickBox(done)}`}
    >
      <Mark is="check" />
    </span>
  )
}
