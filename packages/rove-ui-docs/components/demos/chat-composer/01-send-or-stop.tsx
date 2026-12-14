import { SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"

export default function ChatComposerSendOrStop() {
  return (
    <>
      <SendOrStop stops={false} ready={false} busy={false} sendLabel="Send" stopLabel="Stop" onStop={() => {}} />
      <SendOrStop stops={false} ready busy={false} sendLabel="Send" stopLabel="Stop" onStop={() => {}} />
      <SendOrStop stops={false} ready busy sendLabel="Send" stopLabel="Stop" onStop={() => {}} />
      <SendOrStop stops ready={false} busy={false} sendLabel="Send" stopLabel="Stop" onStop={() => {}} />
    </>
  )
}
