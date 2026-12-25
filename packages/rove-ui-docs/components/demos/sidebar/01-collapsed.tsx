import { Sidebar } from "@sma1lboy/rove-ui/display/sidebar.tsx"
import { useState } from "react"

export default function SidebarCollapsedDemo() {
  const [page, setPage] = useState("inbox")
  const [collapsed, setCollapsed] = useState(true)
  return (
    <div className="flex h-56 w-narrow:h-auto rounded-overlay bg-canvas">
      <Sidebar
        label="Main"
        collapsed={collapsed}
        onCollapse={setCollapsed}
        header={<span className="font-semibold">Rove</span>}
        value={page}
        onSelect={setPage}
        groups={[
          {
            items: [
              { id: "inbox", label: "Inbox", icon: "inbox" },
              { id: "sessions", label: "Sessions", icon: "message" },
              { id: "kanban", label: "Kanban", icon: "layout-kanban" },
            ],
          },
          { title: "Set up", items: [{ id: "settings", label: "Settings", icon: "settings" }] },
        ]}
      />
    </div>
  )
}
