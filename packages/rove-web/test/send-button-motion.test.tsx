import { describe, expect, test } from "bun:test"
import { SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { renderToStaticMarkup } from "react-dom/server"

const html = (props: { stops: boolean; ready: boolean; busy: boolean }) =>
  renderToStaticMarkup(<SendOrStop {...props} sendLabel="Send" stopLabel="Stop" onStop={() => {}} />)

describe("SendOrStop", () => {
  test("the send and stop icons are still on their first frame", () => {
    expect(html({ stops: false, ready: false, busy: false })).not.toContain("animate-pop-in")
    expect(html({ stops: false, ready: true, busy: false })).not.toContain("animate-pop-in")
    expect(html({ stops: true, ready: false, busy: false })).not.toContain("animate-pop-in")
  })
})
