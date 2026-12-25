import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Alert } from "@sma1lboy/rove-ui/display/alert.tsx"
import { useState } from "react"

export default function AlertDismissDemo() {
  const [shown, setShown] = useState(true)
  return (
    <div className="flex min-h-20 w-full max-w-md flex-col items-center gap-2">
      {shown ? (
        <div className="w-full">
          <Alert tone="info" title="Tip" onDismiss={() => setShown(false)}>
            Press ⌘K anywhere to jump to a session.
          </Alert>
        </div>
      ) : (
        <Button onClick={() => setShown(true)}>Show it again</Button>
      )}
    </div>
  )
}
