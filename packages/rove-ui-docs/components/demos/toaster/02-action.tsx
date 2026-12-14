import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Toaster, showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { useState } from "react"

export default function ToasterAction() {
  const [tries, setTries] = useState(0)
  return (
    <>
      <Button
        onClick={() =>
          showToast({
            id: Date.now(),
            tone: "error",
            text: "Push rejected",
            action: { label: "Retry", run: () => setTries(tries + 1) },
          })
        }
      >
        Push branch
      </Button>
      <span className="text-meta text-muted-foreground">Retries: {tries}</span>
      <Toaster />
    </>
  )
}
