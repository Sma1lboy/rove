import { Mark } from "./glyph.tsx"

export function TaskBox({ done }: { done: boolean }) {
  return (
    <span
      role="img"
      aria-label={done ? "done" : "not done"}
      className={`mr-1.5 -ml-5 inline-grid size-4 translate-y-[3px] place-items-center rounded-sm border-hairline ${done ? "border-accent bg-accent text-paper" : "border-line-active bg-surface text-transparent"}`}
    >
      <Mark is="check" />
    </span>
  )
}
