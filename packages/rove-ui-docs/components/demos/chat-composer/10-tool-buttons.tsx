import { chatMic, chatTool } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useState } from "react"

export default function ChatComposerToolButtons() {
  const [on, setOn] = useState(true)
  const [recording, setRecording] = useState(true)
  return (
    <div className="flex items-center gap-1 rounded-panel border-hairline border-border/60 bg-panel p-3">
      <button type="button" className={chatTool()} title="Attach a file" aria-label="Attach a file">
        <Icon name="paperclip" />
      </button>
      <button
        type="button"
        className={chatTool(on)}
        title="Plan first"
        aria-label="Plan first"
        aria-pressed={on}
        onClick={() => setOn(!on)}
      >
        <Icon name="clock" />
      </button>
      <button type="button" className={chatTool()} title="Add a photo" aria-label="Add a photo" disabled>
        <Icon name="photo" />
      </button>
      <button
        type="button"
        className={chatMic(recording)}
        title={recording ? "Stop recording" : "Record a message"}
        aria-label={recording ? "Stop recording" : "Record a message"}
        onClick={() => setRecording(!recording)}
      >
        {recording ? "0:07" : <Icon name="microphone" />}
      </button>
    </div>
  )
}
