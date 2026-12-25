import { Conversation } from "@sma1lboy/rove-ui/ai/conversation.tsx"
import { CelestialPlate } from "@sma1lboy/rove-ui/celestial.tsx"

export default function ConversationEmpty() {
  return (
    <div className="flex h-80 w-full max-w-xl flex-col rounded-panel bg-panel outline-hairline outline-border/60">
      <Conversation
        empty={
          <>
            <CelestialPlate scene="orbit" className="size-24 text-subtle-foreground" />
            <p className="m-0 font-sans text-title font-medium text-foreground">Nothing here yet</p>
            <p className="m-0 font-sans text-body text-muted-foreground">Ask for a change and the agent starts.</p>
          </>
        }
      />
    </div>
  )
}
