import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { useState } from "react"

export default function ToolbarSearchSize() {
  const [toolbar, setToolbar] = useState("login")
  const [form, setForm] = useState("worktree")
  return (
    <>
      <ToolbarSearch size="toolbar" label="Search sessions" value={toolbar} onChange={setToolbar} />
      <ToolbarSearch size="form" label="Search branches" value={form} onChange={setForm} />
    </>
  )
}
