import { launch, sleep, until } from "./app.ts"
import { type Backend, PLAIN_CHAT } from "./backend.ts"
import { row } from "./probe.ts"
import type { Report } from "./report.ts"

const BOX = `[...document.querySelectorAll("textarea")].find((el) => el.placeholder && el.getBoundingClientRect().width > 100)`
const MIDDLE = `(() => { const r = (${BOX})?.getBoundingClientRect(); return r ? [r.left + 60, r.top + r.height / 2] : null })()`

export async function checkNotification(report: Report, backend: Backend) {
  const app = await launch({ ROVE_MYGO_URL: backend.url })
  try {
    const at = async (script: string) => (await until(script.slice(0, 60), () => app.ev(script), 15_000)) as number[]
    const open = async (name: string) => {
      const [x, y] = await at(row(name))
      await app.click(x!, y!)
      await sleep(1500)
    }
    await app.ev(`globalThis.__notices = (all) => (globalThis.__noticed = all)`)
    await app.ev("Notification.requestPermission()")
    await open(PLAIN_CHAT)
    const [x, y] = await at(MIDDLE)
    await app.click(x!, y!)
    await app.type("ping the notifier")
    await app.press("Enter")
    await app.ev(`__host("visibility-check", "blur")`)
    await open("Yuzu")
    const noticed = (await until(
      "a notification",
      async () => {
        await app.ev(`__host("notice-check", "read")`)
        return app.ev("globalThis.__noticed?.length ? globalThis.__noticed : null")
      },
      30_000,
    )) as { ID: string; Title: string; Body: string }[]
    report.add("notification sent", true, `${noticed[0]!.Title}: ${noticed[0]!.Body}`)
    const before = await app.ev("document.title")
    await app.ev(`__host("notice-check", "click")`)
    const after = await until(
      "the notification's chat",
      async () => {
        const title = (await app.ev("document.title")) as string
        return title !== before && title.includes(PLAIN_CHAT) && title
      },
      8000,
    ).catch(String)
    report.add("notification click opens its chat", String(after).includes(PLAIN_CHAT), `${before} -> ${after}`)
  } finally {
    await app.close()
  }
}
