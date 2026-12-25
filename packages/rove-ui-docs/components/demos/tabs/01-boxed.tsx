import { Tabs } from "@sma1lboy/rove-ui/tabs.tsx"
import { useState } from "react"

export default function TabsBoxed() {
  const [tab, setTab] = useState("chat")
  return (
    <Tabs
      boxed
      label="Session"
      tabs={[
        { id: "chat", label: "Chat" },
        { id: "diff", label: "Diff" },
        { id: "terminal", label: "Terminal" },
      ]}
      value={tab}
      onChange={setTab}
    />
  )
}
