import { type App, sleep, until } from "./app.ts"

export type Rect = [path: string, x: number, y: number, w: number, h: number, drawn: number, name: string]

export const RECTS = `(() => {
  const out = []
  const half = (x) => Math.round(x * 2) / 2
  const walk = (parent, path) => [...parent.children].forEach((el, i) => {
    const r = el.getBoundingClientRect(), at = path + "/" + i + el.localName
    if (r.width || r.height)
      out.push([at, half(r.left), half(r.top), half(r.width), half(r.height), !globalThis.__host || el.bx ? 1 : 0,
        (el.getAttribute("class") ?? "").slice(0, 90)])
    if (el.localName !== "svg") walk(el, at)
  })
  walk(document.getElementById("root"), "")
  return out
})()`

export const find = (text: string) => `(() => {
  const wanted = ${JSON.stringify(text)}
  const named = [...document.querySelectorAll("*")].filter((el) => {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join("").trim()
    if (own !== wanted && el.getAttribute("aria-label") !== wanted && el.getAttribute("title") !== wanted) return false
    const r = el.getBoundingClientRect()
    return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== "hidden"
  })
  const r = named.at(-1)?.getBoundingClientRect()
  return r ? [r.left + Math.min(r.width / 2, 60), r.top + r.height / 2] : null
})()`

export const row = (text: string) => `(() => {
  const el = [...document.querySelectorAll("[data-row] *")]
    .find((el) => el.childElementCount === 0 && el.textContent.trim() === ${JSON.stringify(text)})
  const r = el?.getBoundingClientRect()
  return r ? [r.left + 20, r.top + r.height / 2] : null
})()`

export const reveal = (text: string) => `(() => {
  const el = [...document.querySelectorAll("[data-row] *")]
    .find((el) => el.childElementCount === 0 && el.textContent.trim() === ${JSON.stringify(text)})
  el?.scrollIntoView({ block: "center" })
  return !!el
})()`

export function compareRects(browser: Rect[], ours: Rect[]) {
  const mine = new Map(ours.filter((r) => r[5]).map((r) => [r[0], r]))
  const theirs = new Map(browser.map((r) => [r[0], r]))
  const near = (a: number, b: number) => Math.abs(a - b) <= 1
  const wrong = new Set<string>()
  let same = 0
  for (const r of browser) {
    const m = mine.get(r[0])
    if (!m) continue
    if (near(r[3], m[3]) && near(r[4], m[4])) same++
    else wrong.add(r[0])
  }
  const moved = browser.filter((r) => {
    const parent = r[0].replace(/\/[^/]*$/, "")
    const [up, m, mup] = [theirs.get(parent), mine.get(r[0]), mine.get(parent)]
    if (!up || !m || !mup || wrong.has(r[0]) || wrong.has(parent)) return false
    return !near(m[1] - mup[1], r[1] - up[1]) || !near(m[2] - mup[2], r[2] - up[2])
  })
  const inner = [...wrong].filter((path) => ![...wrong].some((other) => other !== path && other.startsWith(`${path}/`)))
  const missing = browser.length - same - wrong.size
  const show = (path: string) => {
    const [a, b] = [theirs.get(path)!, mine.get(path)!]
    return `${a[3]}x${a[4]} is ${b[3]}x${b[4]}  ${path.split("/").slice(-3).join("/")} ${a[6]}`
  }
  const absent = browser.filter((r) => !mine.has(r[0])).map((r) => `missing ${r[0].split("/").slice(-3).join("/")} ${r[6]}`)
  return { same, wrong: wrong.size, moved: moved.length, missing, details: [...inner.map(show), ...absent] }
}

export const CHAT = "Verify refund webhook signatures"
export const MESSAGE = "Signature check added; the tests pass."
export const TERMINAL_LINE = "OpenAI Codex"
export const messageShown = `!!document.querySelector('[data-tp-part="transcript-thread"]')?.textContent.includes(${JSON.stringify(MESSAGE)})`
export const chatButton = `(() => {
  const r = document.querySelector('button[aria-label="Chat"]')?.getBoundingClientRect()
  return r ? [r.left + r.width / 2, r.top + r.height / 2] : null
})()`

// rove-web throws a session's terminal away and makes another once it learns
// which engine runs in it, a second or so after the session opened. What is
// typed in between can be lost, in Chromium too, so a check begins after that.
export async function terminalReady(app: App) {
  await until("the terminal", () => app.ev("!!globalThis.__terminal?.sized"))
  const first = await app.ev("__terminal.id")
  await until("the second terminal", () => app.ev(`__terminal?.id > ${first} && __terminal.sized`), 6000).catch(() => {})
  await sleep(500)
}
