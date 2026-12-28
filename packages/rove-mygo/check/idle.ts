import { type App, launch, sleep, until } from "./app.ts"
import { CHAT, TERMINAL_LINE, chatButton, find, messageShown } from "./probe.ts"
import type { Report } from "./report.ts"

// A copy of a session's mark, alone on the page. One dot of it is taken through
// 100 steps at once by a clock of its own, then shows what its loop never had.
const DOT = `(() => {
  const mark = document.querySelector("[data-dots]").cloneNode(true)
  mark.style.cssText = "position:fixed;left:600px;top:300px"
  globalThis.__dot = mark.children[4]
  document.body.append(mark)
  document.getElementById("root").style.display = "none"
})()`
const LOOP = `(() => {
  const real = performance.now
  let at = real.call(performance)
  performance.now = () => at
  try {
    for (let i = 0; i < 100; i++) {
      at += 80
      __dot.style.opacity = (0.675 + 0.325 * Math.cos((2 * Math.PI * (i % 15)) / 15)).toFixed(3)
    }
  } finally {
    performance.now = real
  }
  return __dot.lp.n
})()`

async function loopLost(app: App, report: Report) {
  const drawn = async () => {
    await app.ev(`(delete globalThis.__memory, __host("memory", ""))`)
    const { frames, tables } = (await until("the app's numbers", () => app.ev("globalThis.__memory ?? null"))) as any
    return { frames: frames as number, layers: tables.floats as number }
  }
  await app.ev(DOT)
  await sleep(500)
  const known = await app.ev(LOOP)
  await sleep(2000)
  const before = await drawn()
  for (const level of [0.2, 0.3, 0.2]) {
    await app.ev(`(__dot.style.opacity = "${level}")`)
    await sleep(200)
  }
  await sleep(800)
  const after = await drawn()
  const [frames, left] = [after.frames - before.frames, await app.ev("__dot.lp.n")]
  report.add(
    "idle: a dot that leaves its loop is not drawn again",
    known > 0 && left === 0 && before.layers === 1 && frames === 0,
    `a loop of ${known} steps, then of ${left}; ${before.layers} layers, then ${after.layers}; ${frames} frames`,
  )
}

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
    await loopLost(app, report)
  } finally {
    await app.close()
  }
}
