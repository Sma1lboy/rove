import { AttachThumbs } from "@sma1lboy/rove-ui/attach.tsx"
import { useState } from "react"

export default function AttachDemo() {
  const [items, setItems] = useState([
    { id: "log", name: "trace.log", size: 20480 },
    {
      id: "shot",
      name: "login.png",
      size: 348160,
      thumb:
        "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'%3E%3Crect width='8' height='8' fill='%23b8532f'/%3E%3Ccircle cx='4' cy='4' r='2' fill='%23f4efe6'/%3E%3C/svg%3E",
    },
  ])
  return (
    <div className="rounded-panel border-hairline border-border/60 bg-panel p-edge-2">
      <AttachThumbs items={items} onRemove={(id) => setItems(items.filter((item) => item.id !== id))} />
    </div>
  )
}
