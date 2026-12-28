import { type App, launch, sleep, until } from "./app.ts"
import { type Backend, PLAIN_CHAT } from "./backend.ts"
import { row } from "./probe.ts"
import type { Report } from "./report.ts"

const THREAD = `document.querySelector('[data-tp-part="transcript-thread"]')`
const LENGTH = `${THREAD}?.textContent.length ?? 0`
const BOX = `(() => {
  const el = [...document.querySelectorAll("textarea")].find((el) => el.placeholder && el.getBoundingClientRect().width > 100)
  const r = el?.getBoundingClientRect()
  return r ? [r.left + 60, r.top + r.height / 2] : null
})()`

export async function checkLive(report: Report, backend: Backend) {
  const app = await launch({ ROVE_MYGO_URL: backend.url })
  try {
    await streams(app, report)
    await reconnects(app, report, backend)
  } finally {
    await app.close()
  }
}

async function streams(app: App, report: Report) {
  await app.click(...((await until("the chat's row", () => app.ev(row(PLAIN_CHAT)))) as [number, number]))
  await sleep(1200)
  await app.click(...((await until("the text box", () => app.ev(BOX))) as [number, number]))
  const from = await app.ev(LENGTH)
  await app.type("stream 4s please")
  await app.press("Enter")
  const seen = new Set<number>()
  for (const end = performance.now() + 5500; performance.now() < end; await sleep(60)) seen.add(await app.ev(LENGTH))
  const grew = Math.max(...seen) - from
  report.add("live: a reply streams in", seen.size > 15 && grew > 700, `${seen.size} steps, ${grew} characters`)
}

async function reconnects(app: App, report: Report, backend: Backend) {
  await backend.disconnect()
  const told = await until(
    "the page to say it is offline",
    () => app.ev(`/reconnect|offline|connection|disconnected/i.test(document.body.textContent)`),
    20_000,
  ).then(
    () => true,
    () => false,
  )
  report.add("live: the page says the connection is lost", told)
  await backend.reconnect()
  await sleep(3000)
  const mark = "after the break"
  await app.click(...((await until("the text box", () => app.ev(BOX))) as [number, number]))
  await app.type(`${mark} 0s`)
  await app.press("Enter")
  const back = await until(mark, () => backend.sent(PLAIN_CHAT).some((text) => text.includes(mark)), 25_000).then(
    () => true,
    () => false,
  )
  report.add("live: it works again once the server is back", back)
}
