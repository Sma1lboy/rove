import { SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"

const STATES = [
  { note: "nothing typed", stops: false, ready: false, busy: false },
  { note: "ready", stops: false, ready: true, busy: false },
  { note: "sending", stops: false, ready: true, busy: true },
  { note: "agent working", stops: true, ready: false, busy: false },
]

export default function ChatComposerSendOrStop() {
  return (
    <div className="flex flex-wrap justify-center gap-x-6 gap-y-4 rounded-panel border-hairline border-border/60 bg-panel px-6 py-5">
      {STATES.map(({ note, ...state }) => (
        <span key={note} className="flex flex-col items-center gap-2 text-meta text-muted-foreground">
          <SendOrStop {...state} sendLabel="Send" stopLabel="Stop" onStop={() => {}} />
          {note}
        </span>
      ))}
    </div>
  )
}
