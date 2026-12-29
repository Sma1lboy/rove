import { type HostedSessionRpc, writeHostedPrompt } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { expect, it } from "vitest"

const KEY = "task::tab-1"
const RULE = "─".repeat(60)
const SPINNER = "⣯ Running command... 3s"

function agy(screenAfter: (pressed: readonly string[]) => readonly string[]) {
  const written: string[] = []
  const request = async (name: string, payload?: { data?: string }) => {
    if (name === "pty.list") return { sessions: [{ key: KEY, alive: true, pid: 123, command: ["agy"], title: "" }] }
    if (name === "pty.write") {
      written.push(payload?.data ?? "")
      return { written: true }
    }
    const typed = written.length === 1 ? "use the other branch" : ""
    const lines = [...screenAfter(written.slice(1)), RULE, `> ${typed}`, RULE, "esc to cancel"]
    const data = Buffer.from(lines.join("\r\n")).toString("base64")
    return { exists: true, alive: true, pid: 123, offset: 0, sinceValid: false, cols: 60, rows: 24, data }
  }
  const send = () =>
    writeHostedPrompt({ request } as unknown as HostedSessionRpc, KEY, "use the other branch", {
      vendor: "antigravity",
      engineBin: "agy",
      ready: true,
      snapshot: async () => "123 1 -zsh\n456 123 agy\n",
    })
  return { send, keys: () => written.slice(1) }
}

it("a message Antigravity queued is moved into the running turn with the key its own screen names", async () => {
  const bot = agy((pressed) =>
    pressed.length === 1
      ? [SPINNER, "▸ use the other branch and keep the old one (alt+m to send", "  immediately)"]
      : [SPINNER],
  )
  expect(await bot.send()).not.toBeNull()
  expect(bot.keys()).toEqual(["\r", "\x1bm"])
})

it("presses nothing more when Antigravity took the message itself, or was at rest", async () => {
  const older = agy((pressed) => (pressed.length ? [SPINNER, "▸ use the other branch"] : [SPINNER]))
  await older.send()
  expect(older.keys()).toEqual(["\r"])
  const resting = agy(() => ["The key is called: alt+m to send immediately"])
  await resting.send()
  expect(resting.keys()).toEqual(["\r"])
})
