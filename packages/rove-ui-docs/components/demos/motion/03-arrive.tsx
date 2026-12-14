import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"

export default function MotionArrive() {
  const [rows, setRows] = useState([{ id: 1, name: "Refunds round to the cent" }])
  const [next, setNext] = useState(2)
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <Button
        onClick={() => {
          setRows([...rows, { id: next, name: `Session ${next}` }])
          setNext(next + 1)
        }}
      >
        Add a session
      </Button>
      <div className="flex flex-col rounded-md border border-border bg-card p-1.5">
        {rows.map((row, i) => (
          <Arrive key={row.id} fresh={i > 0} leave={() => true}>
            <button
              type="button"
              className="rounded-sm px-2 py-1 text-left text-meta hover:bg-accent"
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
