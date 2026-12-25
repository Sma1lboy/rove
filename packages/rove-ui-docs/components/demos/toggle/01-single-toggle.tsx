import { Toggle } from "@sma1lboy/rove-ui/forms/toggle.tsx"
import { useState } from "react"

export default function ToggleSingle() {
  const [pinned, setPinned] = useState(true)
  const [watch, setWatch] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Toggle pressed={pinned} onChange={setPinned} label="Pinned" icon="pin-filled" />
      <Toggle pressed={watch} onChange={setWatch} label="Watch" icon="eye" />
      <Toggle pressed={watch} onChange={setWatch} label="Watch this session" icon="bell" iconOnly />
      <Toggle pressed={false} onChange={() => {}} label="Archived" icon="archive" disabled />
    </div>
  )
}
