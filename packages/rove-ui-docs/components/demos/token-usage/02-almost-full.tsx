import { TokenUsage } from "@sma1lboy/rove-ui/ai/token-usage.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

export default function TokenUsageAlmostFull() {
  const [used, setUsed] = useState(186_000)
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <TokenUsage used={used} limit={200_000} cost="$4.10" />
      <Button size="sm" className="self-start" onClick={() => setUsed(used > 100_000 ? 41_000 : 186_000)}>
        {used > 100_000 ? "Compact" : "Fill it again"}
      </Button>
    </div>
  )
}
