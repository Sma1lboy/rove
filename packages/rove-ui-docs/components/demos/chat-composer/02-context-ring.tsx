import { ContextRing } from "@sma1lboy/rove-ui/chat-composer.tsx"

export default function ChatComposerContextRing() {
  return (
    <>
      <ContextRing percent={25} label="Context is 25% full" onClick={() => {}} />
      <ContextRing percent={75} label="Context is 75% full" onClick={() => {}} />
      <ContextRing percent={95} label="Context is 95% full" onClick={() => {}} />
    </>
  )
}
