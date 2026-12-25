import { MenuBackRow, OptionRow } from "@sma1lboy/rove-ui/option-list.tsx"
import { useState } from "react"

const PLACES = ["rove", "landing"]

export default function OptionListMenuBackRow() {
  const [at, setAt] = useState("")
  return (
    <div className="flex w-64 flex-col gap-0.5 rounded-overlay border-hairline border-border/60 bg-popover p-edge-1 shadow-popover">
      <MenuBackRow label="Move to" onHover={() => setAt("")} onClick={() => {}} />
      {PLACES.map((place) => (
        <OptionRow
          key={place}
          option={{ id: place, label: place }}
          checked={false}
          multi={false}
          cursor={at === place}
          onHover={() => setAt(place)}
          onPick={() => {}}
        />
      ))}
    </div>
  )
}
