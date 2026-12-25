import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"

export default function MotionArrive() {
  const [rows, setRows] = useState([{ id: 1, name: "Refunds round to the cent" }])
  const [next, setNext] = useState(2)
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <Button
        className="self-start"
        onClick={() => {
          setRows([...rows, { id: next, name: `Session ${next}` }])
          setNext(next + 1)
        }}
      >
        Add a session
      </Button>
      <div className="flex flex-col rounded-overlay border-hairline border-border/60 bg-panel p-edge-1">
        {rows.map((row, i) => (
          <Arrive key={row.id} fresh={i > 0} leave={() => true}>
            <button
              type="button"
              className="min-h-8 rounded-item px-3 py-1 text-left font-medium hover:bg-accent"
              onClick={() => setRows(rows.filter((each) => each.id !== row.id))}
            >
              {row.name}
            </button>
          </Arrive>
        ))}
      </div>
    </div>
  )
}
