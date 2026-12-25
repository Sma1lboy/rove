import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { useState } from "react"

export default function MotionArrivePlain() {
  const [notes, setNotes] = useState([{ id: 1, text: "Ran 214 tests, all pass." }])
  const [next, setNext] = useState(2)
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <Button
        className="self-start"
        onClick={() => {
          setNotes([...notes, { id: next, text: `Note ${next}: edited src/refunds/round.ts.` }])
          setNext(next + 1)
        }}
      >
        Add a note
      </Button>
      <div className="flex flex-col gap-2">
        {notes.map((note, i) => (
          <Arrive key={note.id} plain fresh={i > 0} leave={() => true}>
            <button
              type="button"
              className="cursor-pointer text-left text-meta text-muted-foreground hover:text-foreground"
              onClick={() => setNotes(notes.filter((each) => each.id !== note.id))}
            >
              {note.text}
            </button>
          </Arrive>
        ))}
      </div>
    </div>
  )
}
