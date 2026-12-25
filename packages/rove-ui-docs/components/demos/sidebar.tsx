import { Avatar } from "@sma1lboy/rove-ui/display/avatar.tsx"
import { Sidebar, type SidebarGroup } from "@sma1lboy/rove-ui/display/sidebar.tsx"
import { useState } from "react"

const GROUPS: SidebarGroup[] = [
  {
    items: [
      { id: "inbox", label: "Inbox", icon: "inbox", count: 3 },
      { id: "sessions", label: "Sessions", icon: "message", count: 12 },
      { id: "kanban", label: "Kanban", icon: "layout-kanban" },
    ],
  },
  {
    title: "Workspaces",
    items: [
      {
        id: "rove",
        label: "rove",
        icon: "folder",
        children: [
          { id: "rove-main", label: "main" },
          { id: "rove-cold", label: "perf/cold-start", count: 2 },
        ],
      },
      { id: "codefox", label: "codefox", icon: "folder" },
    ],
  },
  { title: "Set up", items: [{ id: "settings", label: "Settings", icon: "settings" }] },
]

export default function SidebarDemo() {
  const [page, setPage] = useState("sessions")
  const [collapsed, setCollapsed] = useState(false)
  return (
    <div className="flex h-96 w-full max-w-lg w-narrow:h-auto w-narrow:w-fit overflow-hidden rounded-overlay bg-canvas">
      <Sidebar
        label="Main"
        groups={GROUPS}
        value={page}
        onSelect={setPage}
        collapsed={collapsed}
        onCollapse={setCollapsed}
        header={<span className="truncate font-semibold">Rove</span>}
        footer={
          <>
            <Avatar name="Ada Lovelace" tone="primary" size="sm" className="mx-1" />
            <span className="min-w-0 truncate text-meta text-muted-foreground">ada@rove.run</span>
          </>
        }
      />
      <div className="m-2 ml-0 grid min-w-0 flex-1 place-items-center w-narrow:hidden rounded-panel bg-panel text-muted-foreground">
        {page}
      </div>
    </div>
  )
}
