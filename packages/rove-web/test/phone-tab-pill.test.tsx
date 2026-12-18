import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { type PhoneTab, PhoneTabBar } from "../src/ui/phone.tsx"

const tabs = (on: string): PhoneTab[] =>
  ["sessions", "bots", "new", "inbox", "more"].map((id) => ({
    id,
    label: id,
    icon: "add",
    active: id === on,
    onClick: () => {},
  }))

test("the phone tab bar marks the current tab with one pill that slides by whole slots", () => {
  const html = renderToStaticMarkup(<PhoneTabBar label="tabs" tabs={tabs("inbox")} />)
  expect(html.match(/data-tab-pill/g)?.length).toBe(1)
  expect(html).toMatch(/translate:300% 0[^>]*data-tab-pill/)
  expect(html).toMatch(/transition-\[translate\][^"]*motion-reduce:transition-none/)
  expect(html).not.toMatch(/<button[^>]*bg-secondary/)
})
