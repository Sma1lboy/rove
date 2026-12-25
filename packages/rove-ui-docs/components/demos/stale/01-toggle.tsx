import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useState } from "react"

export default function StaleToggle() {
  const [stale, setStale] = useState(false)
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <Button className="self-start" onClick={() => setStale(!stale)}>
        {stale ? "Fresh again" : "Make it stale"}
      </Button>
      <Stale stale={stale}>
        <p className="m-0">nightly dependency audit</p>
        <p className="m-0">docs link check</p>
      </Stale>
    </div>
  )
}
