import { ToolbarSearch } from "@sma1lboy/rove-ui/toolbar-search.tsx"
import { useState } from "react"

export default function ToolbarSearchDemo() {
  const [value, setValue] = useState("")
  return <ToolbarSearch label="Search sessions" placeholder="Search sessions" value={value} onChange={setValue} />
}
