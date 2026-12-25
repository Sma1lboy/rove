import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { useState } from "react"

export default function TabsLongLabels() {
  const [tab, setTab] = useState("refunds")
  return (
    <div className="w-full max-w-xs">
      <Tabs
        full
        label="Sessions"
        tabs={[
          { id: "refunds", label: "Refunds round to the cent" },
          { id: "login", label: "Fix the login redirect" },
          { id: "search", label: "Search" },
        ]}
        value={tab}
        onChange={setTab}
      />
    </div>
  )
}
