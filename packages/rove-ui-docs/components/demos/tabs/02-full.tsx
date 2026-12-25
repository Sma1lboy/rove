import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { useState } from "react"

export default function TabsFull() {
  const [tab, setTab] = useState("running")
  return (
    <div className="w-full max-w-sm">
      <Tabs
        full
        label="Sessions"
        tabs={[
          { id: "running", label: "Running" },
          { id: "waiting", label: "Waiting" },
          { id: "done", label: "Done" },
        ]}
        value={tab}
        onChange={setTab}
      />
    </div>
  )
}
