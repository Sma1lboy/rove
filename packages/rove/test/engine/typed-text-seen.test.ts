import type { HostedSessionRpc } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { SUBMIT_DELAY_MS, untilTypedTextSeen } from "@sma1lboy/rove-core/engine/session/typed-text-seen.ts"
import { expect, it } from "vitest"

const KEY = "task::tab-1"

async function waited(prompt: string, drawn: string, over: { since?: number; sinceValid?: boolean } = {}) {
  const began = Date.now()
  const request = async () => ({
    alive: true,
    offset: 9,
    sinceValid: over.sinceValid ?? true,
    data: Buffer.from(Date.now() - began >= 20 ? drawn : "").toString("base64"),
  })
  await untilTypedTextSeen(
    { request: request as unknown as HostedSessionRpc["request"] },
    KEY,
    prompt,
    "since" in over ? over.since : 1,
  )
  return Date.now() - began
}
const FULL = SUBMIT_DELAY_MS - 5

it("Enter follows as soon as the message is drawn in the input box, also when the engine jumps between words", async () => {
  expect(
    await waited("please fix the login page", "\x1b[3;3Hplease\x1b[3;10Hfix the\x1b[3;18Hlogin page"),
  ).toBeLessThan(FULL)
  expect(await waited("请帮我修一下登录页面的按钮", "\x1b[3;3H请帮我修一下登录页面的按钮")).toBeLessThan(FULL)
})

it.each([
  ["several lines", "first line\nplease fix the login page", "please fix the login page", {}],
  ["a paste the engine folds up", "x".repeat(4000), "[Pasted Content 4000 chars]", {}],
  ["a few letters, which any repaint may contain", "ok", "ok", {}],
  ["only part of it drawn", "please fix the login page", "please fix the", {}],
  ["output whose start is unknown", "please fix the login page", "please fix the login page", { since: undefined }],
  ["output that has rolled past", "please fix the login page", "please fix the login page", { sinceValid: false }],
])("waits the full time for %s", async (_name, prompt, drawn, over) => {
  expect(await waited(prompt, drawn, over)).toBeGreaterThanOrEqual(FULL)
})
