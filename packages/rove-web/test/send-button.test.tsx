import { expect, test } from "bun:test"
import { SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { renderToStaticMarkup } from "react-dom/server"

const button = (stops: boolean) =>
  renderToStaticMarkup(
    <SendOrStop stops={stops} ready busy={false} sendLabel="Send" stopLabel="Stop" onStop={() => {}} />,
  )

test("the send button is named for screen readers and shows no tip; stop keeps its tip", () => {
  expect(button(false)).toContain('aria-label="Send"')
  expect(button(false)).not.toContain("title=")
  expect(button(true)).toContain('title="Stop"')
})
