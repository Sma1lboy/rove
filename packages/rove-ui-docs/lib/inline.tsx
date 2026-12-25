import type { ReactNode } from "react"

const CODE =
  "rounded-[calc(var(--radius-item)_-_0.25rem)] bg-control px-1 py-0.5 font-mono text-[0.9em] text-foreground"

export function inline(text: string): ReactNode {
  return text.split("`").map((part, i) =>
    i % 2 ? (
      <code key={`${i}-${part}`} className={CODE}>
        {part}
      </code>
    ) : (
      part
    ),
  )
}
