import { ContextRing } from "@sma1lboy/rove-ui/chat-composer.tsx"

export default function ChatComposerContextRing() {
  return (
    <div className="flex gap-6 rounded-panel border-hairline border-border/60 bg-panel px-6 py-5">
      {[25, 75, 95].map((percent) => (
        <span key={percent} className="flex flex-col items-center gap-2 text-meta text-muted-foreground tabular-nums">
          <ContextRing percent={percent} label={`Context is ${percent}% full`} onClick={() => {}} />
          {percent}%
        </span>
      ))}
    </div>
  )
}
