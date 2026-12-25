import { Message, MessageAvatar, MessagePending } from "@sma1lboy/rove-ui/ai/message.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"

export default function MessageWaiting() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <Message from="user">Run the billing tests again.</Message>
      <Message
        from="assistant"
        name="Rove"
        avatar={
          <MessageAvatar name="Rove">
            <Icon name="planet" />
          </MessageAvatar>
        }
      >
        <MessagePending />
      </Message>
    </div>
  )
}
