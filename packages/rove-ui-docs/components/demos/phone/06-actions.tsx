import { PhoneActions } from "@sma1lboy/rove-ui/phone.tsx"
import { IconPlus } from "@tabler/icons-react"
import { useState } from "react"

export default function PhoneActionsExample() {
  const [last, setLast] = useState("Nothing pressed")
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <div className="flex">
        <PhoneActions
          actions={[
            { label: "Discard", onClick: () => setLast("Discard") },
            { label: "Merge", tone: "accent", onClick: () => setLast("Merge") },
            {
              label: "New session",
              glyph: <IconPlus className="size-5.5" aria-hidden="true" />,
              onClick: () => setLast("New session"),
            },
          ]}
        />
      </div>
      <div className="flex">
        <PhoneActions
          actions={[
            { label: "Open pull request", href: "https://github.com" },
            { label: "Push", disabled: true },
          ]}
        />
      </div>
      <span className="text-meta text-muted-foreground">{last}</span>
    </div>
  )
}
