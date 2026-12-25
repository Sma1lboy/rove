import { type ReactNode, useRef } from "react"
import { type Model, ModelPicker } from "../ai/model-picker"
import { CHAT_PANEL, ChatBar, ChatChip, ContextRing, SendOrStop } from "../chat-composer"
import { cn } from "../cn"
import { GROW, useGrow } from "../grow"
import { Icon } from "../icon"

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  busy,
  models,
  model,
  onModel,
  percent,
  placeholder = "Ask for a change",
  label = "Message",
  lead,
  className,
}: {
  value: string
  onChange: (value: string) => void
  onSend: (text: string) => void
  onStop: () => void
  busy: boolean
  models?: readonly Model[]
  model?: string
  onModel?: (id: string) => void
  percent?: number
  placeholder?: string
  label?: string
  lead?: ReactNode
  className?: string
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const grow = useGrow(value, field)
  const send = () => {
    const text = value.trim()
    if (!text || busy) return
    onSend(text)
    onChange("")
  }
  return (
    <form
      className={cn(CHAT_PANEL, "[--field-max:9rem]", className)}
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
    >
      {lead}
      <textarea
        ref={grow}
        rows={1}
        aria-label={label}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          send()
        }}
        className={cn(
          GROW,
          "block w-full resize-none border-none bg-transparent px-4 pt-3.5 pb-3 font-sans text-title leading-[1.5] text-foreground outline-none placeholder:text-subtle-foreground touch:text-display",
        )}
      />
      <ChatBar
        start={
          <>
            <ChatChip
              icon={<Icon name="paperclip" />}
              label="Attach"
              title="Attach a file"
              part="attach"
              onClick={() => field.current?.focus()}
            />
            {models && model && onModel && <ModelPicker models={models} value={model} onPick={onModel} />}
          </>
        }
        end={
          <>
            {percent !== undefined && (
              <ContextRing percent={percent} label={`Context is ${percent}% full`} onClick={() => {}} />
            )}
            <SendOrStop
              stops={busy}
              ready={value.trim().length > 0}
              busy={false}
              sendLabel="Send"
              stopLabel="Stop"
              onStop={onStop}
            />
          </>
        }
      />
    </form>
  )
}
