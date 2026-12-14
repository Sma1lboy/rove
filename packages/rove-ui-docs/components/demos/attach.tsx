import { AttachThumbs } from "@sma1lboy/rove-ui/attach.tsx"
import { useState } from "react"

export default function AttachDemo() {
  const [items, setItems] = useState([
    { id: "log", name: "trace.log", size: 20480 },
    { id: "shot", name: "login.png", size: 348160, thumb: "/apple-icon.png" },
  ])
  return <AttachThumbs items={items} onRemove={(id) => setItems(items.filter((item) => item.id !== id))} />
}
