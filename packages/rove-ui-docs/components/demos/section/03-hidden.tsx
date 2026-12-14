import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Section } from "@sma1lboy/rove-ui/section.tsx"
import { useState } from "react"

export default function SectionHidden() {
  const [hidden, setHidden] = useState(true)
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <Button onClick={() => setHidden(!hidden)}>{hidden ? "Show archived" : "Hide archived"}</Button>
      <Section title="Archived" hidden={hidden}>
        <span className="text-muted-foreground">Drop the old release script</span>
      </Section>
    </div>
  )
}
