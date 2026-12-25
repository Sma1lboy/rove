import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Section } from "@sma1lboy/rove-ui/section.tsx"
import { useState } from "react"

export default function SectionHidden() {
  const [hidden, setHidden] = useState(true)
  return (
    <div className="flex w-full max-w-sm flex-col items-start gap-3">
      <Button tone="raised" onClick={() => setHidden(!hidden)}>
        {hidden ? "Show archived" : "Hide archived"}
      </Button>
      <Section title="Archived" hidden={hidden}>
        <span className="py-1 text-muted-foreground">Drop the old release script</span>
      </Section>
    </div>
  )
}
