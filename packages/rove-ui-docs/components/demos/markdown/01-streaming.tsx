import { Markdown } from "@sma1lboy/rove-ui/ai/markdown.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useState } from "react"

const TEXT = `### Plan

I will change **one function** and add a test. The fix is in \`src/billing/refund.ts\`:

\`\`\`ts
export function refundShare(lines: Line[], refund: number): number[] {
  const parts = lines.map((line) => Math.floor(refund * line.share))
  parts[parts.length - 1] += refund - parts.reduce((a, b) => a + b, 0)
  return parts
}
\`\`\`

| Check | Result |
| --- | --- |
| Three equal lines | 33.33, 33.33, 33.34 |
| One line | 100.00 |

Then I run [the billing tests](https://example.com/tests) and report back.`

export default function MarkdownStreaming() {
  const [shown, setShown] = useState(TEXT.length)
  useEffect(() => {
    const done = shown >= TEXT.length
    if (done && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = window.setTimeout(() => setShown(done ? 0 : Math.min(TEXT.length, shown + 3)), done ? 4000 : 24)
    return () => window.clearTimeout(id)
  }, [shown])
  return (
    <div className="flex min-h-96 w-full max-w-xl flex-col gap-4">
      <Button size="sm" className="self-start" onClick={() => setShown(0)}>
        Replay
      </Button>
      <Markdown streaming={shown < TEXT.length}>{TEXT.slice(0, shown)}</Markdown>
    </div>
  )
}
