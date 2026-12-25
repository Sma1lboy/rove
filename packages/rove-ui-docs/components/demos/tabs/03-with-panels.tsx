import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { useState } from "react"

const TEXT = {
  summary: "Rounds half up, and keeps the customer's currency.",
  files: "src/refunds/round.ts and one test.",
  checks: "All 214 tests pass.",
}

export default function TabsWithPanels() {
  const [tab, setTab] = useState<keyof typeof TEXT>("summary")
  return (
    <div className="flex w-full max-w-sm flex-col items-start">
      <Tabs
        boxed
        label="Pull request"
        tabs={[
          { id: "summary", label: "Summary" },
          { id: "files", label: "Files" },
          { id: "checks", label: "Checks" },
        ]}
        value={tab}
        onChange={setTab}
        panelClassName="mt-3 w-full rounded-overlay bg-secondary px-4 py-3 text-muted-foreground"
      >
        {TEXT[tab]}
      </Tabs>
    </div>
  )
}
