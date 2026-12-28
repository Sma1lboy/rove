import { launch, sleep, until } from "./app.ts"
import { CHAT, TERMINAL_LINE, chatButton, find, messageShown } from "./probe.ts"
import type { Report } from "./report.ts"

export async function checkIdle(report: Report) {
  const app = await launch({ ROVE_MYGO_MOTION: "full", ROVE_MYGO_REPAINTS: "1" })
  try {
    const click = async (what: string, at: string) =>
      app.click(...((await until(what, () => app.ev(at))) as [number, number]))
    await click("the chat's row", find(CHAT))
    await until(
      "the session's terminal",
      async () => (await app.ev("globalThis.__terminal?.snapshot() ?? ''")).includes(TERMINAL_LINE),
      10_000,
    )
    await click("the chat button", chatButton)
    await until("the messages", () => app.ev(messageShown), 10_000)
    await sleep(5000)
    const from = app.log().length
    await sleep(31_000)
    const said = app.log().slice(from)
    const windows = [...said.matchAll(/last 10 s: (\d+) frames/g)].slice(1, 3).map((m) => Number(m[1]))
    const looping = said.includes("bg-current")
    const frames = windows.reduce((a, b) => a + b, 0)
    report.add(
      "idle: a chat with looping dots draws no frames for 20 s",
      windows.length === 2 && looping && frames <= 1,
      `frames per 10 s ${windows.join(",")}${looping ? "" : ", but no dot was looping"}${frames > 1 ? `\n${said}` : ""}`,
    )
  } finally {
    await app.close()
  }
}
