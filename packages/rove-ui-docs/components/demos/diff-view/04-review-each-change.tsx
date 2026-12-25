import { type DiffVerdict, DiffView } from "@sma1lboy/rove-ui/ai/diff-view.tsx"
import { useState } from "react"

const BEFORE = `import type { Line } from "./types"

export function refundShare(lines: Line[], refund: number): number[] {
  return lines.map((line) => Math.floor(refund * line.share))
}

export function sum(parts: number[]): number {
  return parts.reduce((a, b) => a + b, 0)
}

export function describe(parts: number[]): string {
  return parts.map((part) => (part / 100).toFixed(2)).join(", ")
}

export function largest(lines: Line[]): number {
  return lines.reduce((best, line, i) => (line.share > lines[best].share ? i : best), 0)
}
`

const AFTER = `import type { Line } from "./types"

export function refundShare(lines: Line[], refund: number): number[] {
  const parts = lines.map((line) => Math.floor(refund * line.share))
  const last = parts.length - 1
  if (last >= 0) parts[last] += refund - sum(parts)
  return parts
}

export function sum(parts: number[]): number {
  return parts.reduce((a, b) => a + b, 0)
}

export function describe(parts: number[]): string {
  return parts.map((part) => (part / 100).toFixed(2)).join(", ")
}

export function largest(lines: Line[]): number {
  if (lines.length === 0) return -1
  return lines.reduce((best, line, i) => (line.share > lines[best].share ? i : best), 0)
}
`

export default function DiffViewReview() {
  const [review, setReview] = useState<Record<number, DiffVerdict | undefined>>({ 0: "kept" })
  const undone = Object.values(review).filter((verdict) => verdict === "undone").length
  return (
    <div className="flex w-full max-w-3xl flex-col gap-3">
      <DiffView
        filename="src/billing/refund.ts"
        before={BEFORE}
        after={AFTER}
        context={2}
        review={review}
        onReview={(change, verdict) => setReview({ ...review, [change]: verdict })}
      />
      <p className="m-0 text-meta text-muted-foreground">
        {undone ? `${undone} of 2 changes will be undone.` : "Both changes will be kept."}
      </p>
    </div>
  )
}
