import { launch, until } from "./app.ts"
import { PAGES, goTo } from "./pages.ts"
import { CHAT, chatButton, find, messageShown } from "./probe.ts"
import type { Report } from "./report.ts"

const DIALOG = `!!document.querySelector('.overlay, dialog[aria-modal="true"], [role="dialog"]')`

export async function checkRestyle(report: Report) {
  const app = await launch({ ROVE_MYGO_QUERY: "x", ROVE_MYGO_DARK: "1" })
  let elements = 0
  const wrong: string[] = []
  const compare = async (after: string) => {
    const now = await app.ev("__staleStyles()")
    elements += now.elements
    if (now.elements < 100) wrong.push(`${after}: only ${now.elements} elements`)
    if (now.wrong) wrong.push(`${after}: ${now.wrong} of ${now.elements}`, ...now.first)
  }
  const click = async (name: string, at = find(name)) =>
    app.click(...((await until(name, () => app.ev(at))) as [number, number]))
  try {
    await until("the page", () => app.ev(find("New session")))
    for (const [name, open] of Object.entries(PAGES)) {
      if (open) await goTo(app, open)
      if (open !== CHAT) {
        const title = JSON.stringify(open ?? "New session")
        await until(name, () =>
          app.ev(`[...document.querySelectorAll("h1")].some(el => el.textContent.trim() === ${title})`),
        )
      }
      await compare(name)
      if (name === "settings") {
        await until("the settings dialog", () => app.ev(DIALOG))
        await app.press("Escape")
        await until("settings to close", () => app.ev(`!(${DIALOG})`))
        await compare("closing settings")
      }
    }
    const shell = `[...document.querySelectorAll("button")].some(el => el.textContent.trim().endsWith("shell"))`
    await click("Retry failed charges")
    await until("the other session", () => app.ev(`!(${messageShown}) && !(${shell})`))
    await click("the chat button", chatButton)
    await until("the second chat", () => app.ev(messageShown))
    await compare("opening the second chat")
    await click(CHAT)
    await until("the first chat", () => app.ev(`(${messageShown}) && ${shell}`))
    await compare("returning to the first chat")
    for (const dark of [false, true]) {
      await app.ev(`(__event({ t: "scheme", dark: ${dark} }), 1)`)
      const mode = dark ? "dark" : "light"
      await until(`the ${mode} theme`, () => app.ev(`document.documentElement.dataset.scheme === "${mode}"`))
      await compare(dark ? "turning dark" : "turning light")
    }
  } finally {
    await app.close()
  }
  report.add(
    "restyle: incremental and fresh styles agree",
    !wrong.length,
    wrong.length ? wrong.join("\n    ") : `${elements} elements`,
  )
}
