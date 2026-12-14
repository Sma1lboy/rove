import { PhoneGroup, PhoneGroupHead, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"
import { useState } from "react"

export default function PhoneGroupHeadExample() {
  const [collapsed, setCollapsed] = useState(false)
  const [added, setAdded] = useState(0)
  return (
    <div className="flex w-full max-w-sm flex-col gap-1.5">
      <div className="flex items-center font-mono text-meta text-muted-foreground">
        <PhoneGroupHead
          label="rove"
          collapsed={collapsed}
          foldLabel={collapsed ? "Show sessions" : "Hide sessions"}
          onToggle={() => setCollapsed(!collapsed)}
          add={{ label: "New session", onClick: () => setAdded(added + 1) }}
        />
      </div>
      {!collapsed && (
        <PhoneGroup>
          <PhoneListRow title="Fix the login redirect" onClick={() => {}} />
          {Array.from({ length: added }, (_, i) => (
            <PhoneListRow key={`new-${i + 1}`} title={`New session ${i + 1}`} onClick={() => {}} />
          ))}
        </PhoneGroup>
      )}
    </div>
  )
}
