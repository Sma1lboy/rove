import type { ReactNode } from "react"

export function codeText(text: ReactNode): ReactNode {
  if (typeof text !== "string" || !text.includes("`")) return text
  return text.split(/`([^`]+)`/).map((part, i) =>
    i % 2 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one sentence never reorder
      <code key={i} className="font-mono">
        {part}
      </code>
    ) : (
      part
    ),
  )
}
