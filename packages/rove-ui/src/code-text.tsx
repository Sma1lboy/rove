import type { ReactNode } from "react"

export function codeText(text: ReactNode): ReactNode {
  if (typeof text !== "string" || !text.includes("`")) return text
  let at = 0
  return text.split(/`([^`]+)`/).map((part, i) => {
    const start = at
    at += part.length
    return i % 2 ? (
      <code
        key={start}
        className="rounded-control bg-foreground/6 text-[color-mix(in_oklab,currentColor_85%,var(--foreground))] box-decoration-clone px-1.25 py-px font-mono"
      >
        {part}
      </code>
    ) : (
      part
    )
  })
}
