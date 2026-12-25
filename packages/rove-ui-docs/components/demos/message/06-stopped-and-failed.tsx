import { Message, MessageAvatar, MessageNotice } from "@sma1lboy/rove-ui/ai/message.tsx"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import type { ReactNode } from "react"

function Reply({ children }: { children: ReactNode }) {
  return (
    <Message
      from="assistant"
      name="Rove"
      avatar={
        <MessageAvatar name="Rove">
          <Icon name="planet" />
        </MessageAvatar>
      }
    >
      {children}
    </Message>
  )
}

export default function MessageStoppedAndFailed() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <Reply>
        refundShare rounds each line down, so three lines of 33.33 add up to
        <MessageNotice className="mt-2" action={<Button size="sm">Continue</Button>}>
          You stopped this reply.
        </MessageNotice>
      </Reply>
      <Reply>
        The fix is in billing/refund.ts. Next I will
        <MessageNotice className="mt-2" tone="failed" action={<Button size="sm">Try again</Button>}>
          The connection dropped after 41 seconds.
        </MessageNotice>
      </Reply>
      <Reply>
        <MessageNotice tone="blocked">
          This reply was held back because it contained a customer's card number.
        </MessageNotice>
      </Reply>
    </div>
  )
}
