import { Artifact } from "@sma1lboy/rove-ui/ai/artifact.tsx"
import { CodeBlock } from "@sma1lboy/rove-ui/ai/code-block.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useState } from "react"

const CODE = `export function refundShare(lines: Line[], refund: number): number[] {
  const parts = lines.map((line) => Math.floor(refund * line.share))
  const last = parts.length - 1
  if (last >= 0) parts[last] += refund - parts.reduce((a, b) => a + b, 0)
  return parts
}

test("keeps every cent on three equal lines", () => {
  expect(refundShare(threeEqualLines, 10000)).toEqual([3333, 3333, 3334])
})
`

export default function ArtifactBeingWritten() {
  const [shown, setShown] = useState(CODE.length)
  useEffect(() => {
    const done = shown >= CODE.length
    if (done && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = window.setTimeout(() => setShown(done ? 0 : Math.min(CODE.length, shown + 4)), done ? 4000 : 30)
    return () => window.clearTimeout(id)
  }, [shown])
  const live = shown < CODE.length
  return (
    <div className="flex w-full max-w-xl flex-col gap-4">
      <Button size="sm" className="self-start" onClick={() => setShown(0)}>
        Replay
      </Button>
      <Artifact className="h-80" icon="code" title="refund.ts" meta={live ? "Writing" : "Version 1"} streaming={live}>
        <CodeBlock code={CODE.slice(0, shown)} language="ts" header={false} lineNumbers maxLines={0} />
      </Artifact>
    </div>
  )
}
