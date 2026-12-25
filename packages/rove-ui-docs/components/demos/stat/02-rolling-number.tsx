import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { RollingNumber } from "@sma1lboy/rove-ui/display/stat.tsx"
import { useState } from "react"

export default function RollingNumberDemo() {
  const [tokens, setTokens] = useState(18204)
  return (
    <div className="flex flex-col items-center gap-4">
      <p className="m-0 text-display font-semibold">
        <RollingNumber value={`$${(tokens / 1000).toFixed(2)}`} /> spent on{" "}
        <RollingNumber value={tokens.toLocaleString("en-US")} /> tokens
      </p>
      <Button onClick={() => setTokens(tokens + 1 + Math.round(Math.random() * 9000))}>Spend more</Button>
    </div>
  )
}
