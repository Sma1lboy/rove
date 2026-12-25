import { AttachThumbs } from "@sma1lboy/rove-ui/attach.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useState } from "react"

const PIXEL =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 56 56'%3E%3Crect width='56' height='56' fill='%23b5532f'/%3E%3Ccircle cx='28' cy='28' r='14' fill='%23faf9f5'/%3E%3C/svg%3E"

export default function AttachLoadingAThumbnail() {
  const [round, setRound] = useState(0)
  return (
    <>
      <AttachThumbs
        key={round}
        items={[
          { id: "a", name: "mark.svg", thumb: PIXEL },
          { id: "b", name: "missing.png", thumb: "/no-such-picture.png" },
          { id: "c", name: "notes.md" },
        ]}
      />
      <Button onClick={() => setRound(round + 1)}>Load again</Button>
    </>
  )
}
