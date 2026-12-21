import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { type PhoneTab, PhoneTabBar } from "../src/ui/phone/phone.tsx"

const tabs = (on: string): PhoneTab[] =>
  ["sessions", "bots", "new", "inbox", "more"].map((id) => ({
    id,
    label: id,
    icon: "add",
    active: id === on,
    onClick: () => {},
  }))

test("the phone tab bar marks the current tab with one pill that slides by whole slots, or fades in with reduced motion", () => {
  const html = renderToStaticMarkup(<PhoneTabBar label="tabs" tabs={tabs("inbox")} />)
  expect(html.match(/data-tab-pill/g)?.length).toBe(1)
  expect(html).toMatch(/transform:translateX\(300%\)[^>]*data-tab-pill/)
  expect(html).toMatch(/transition-transform[^"]*motion-reduce:transition-none/)
  expect(html).toMatch(/data-tab-pill[^>]*><span[^>]*motion-reduce:animate-fade-in/)
  expect(html).not.toMatch(/<button[^>]*bg-secondary/)
})
