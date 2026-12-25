import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useState } from "react"

export default function ErrorLineEmpty() {
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex w-full max-w-xs flex-col gap-1.5 rounded-panel border-hairline border-border/60 bg-panel p-4">
      <span className="font-medium">Push the branch</span>
      <ErrorLine>{error}</ErrorLine>
      <Button
        className="mt-1.5 self-end"
        onClick={() => setError(error ? null : "Could not reach the daemon. Is it running?")}
      >
        {error ? "Clear the error" : "Push"}
      </Button>
    </div>
  )
}
