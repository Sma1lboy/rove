import type { BrowserContext, Locator, Page } from "@playwright/test"
import { check } from "./stand.ts"

const ROWS = 7000
const FIRST_ROWS_MS = 1000
const DRAWN_MS = 5000
const NO_GPU = process.env.ROVE_WALK_BROWSER === "webkit" && process.platform === "linux"
export const words = (i: number) =>
  `row ${i} with **bold**, \`code\` and 一些中文 in one line${i % 9 ? "" : ", long enough to wrap on a phone".repeat(3)}.`
const rows = (make: (i: number) => string) => Array.from({ length: ROWS }, (_, i) => make(i)).join("")
export const texts = {
  bullets: `# Long\n\n${rows((i) => `- ${words(i)}\n`)}\n## The end\n\nlast words\n`,
  paragraphs: `# Long\n\n${rows((i) => `${words(i)}\n\n`)}## The end\n\nlast words\n`,
}
const press = (button: Locator, root: string): Promise<[number, number]> =>
  button.evaluate(async (el, root) => {
    const from = performance.now()
    const shown = async (words: string, all = false) => {
      const there = () =>
        [...document.querySelectorAll<HTMLElement>(root)].some((one) => one.textContent?.includes(words) && !(all && one.querySelector("[data-gap]")))
      while (!there()) await new Promise(requestAnimationFrame)
      await new Promise((done) => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = done
        port2.postMessage(0)
      })
      return Math.round(performance.now() - from)
    }
    ;(el as HTMLElement).click()
    return [await shown("row 5 with bold"), await shown("last words", true)] as [number, number]
  }, root)

const laidOut = (button: Locator, root: string, words: string): Promise<number> =>
  button.evaluate(
    (el, [root, words, most]) =>
      new Promise<number>((done) => {
        el.addEventListener(
          "click",
          () => {
            const from = performance.now()
            const look = () => {
              const took = performance.now() - from
              const there = [...document.querySelectorAll<HTMLElement>(root)].some(
                (one) => one.textContent?.includes(words) && one.getBoundingClientRect().height > 0,
              )
              if (there || took > most) done(Math.round(took))
              else setTimeout(look, 16)
            }
            look()
          },
          { once: true },
        )
      }),
    [root, words, DRAWN_MS] as const,
  )

interface Opened {
  readonly first: number
  readonly drawn: number
  readonly whole: number
}

async function timed<T extends { drawn: number; whole: number }>(button: Locator, root: string, words: string, never: T, run: () => Promise<T>): Promise<T & Opened> {
  const early = NO_GPU && laidOut(button, root, words)
  const seen = await Promise.race([run(), Bun.sleep(4 * DRAWN_MS + 1000).then(() => never)])
  return { ...seen, first: early ? await early : seen.drawn }
}

const NEVER = { drawn: 4 * DRAWN_MS, whole: 4 * DRAWN_MS }

export const pressRows = (button: Locator, root: string) =>
  timed(button, root, "row 5 with bold", NEVER, async () => {
    const [drawn, whole] = await press(button, root)
    return { drawn, whole }
  })

export function checkFirst(what: string, seen: Opened): void {
  check(what, seen.first > 0 && seen.first < FIRST_ROWS_MS, seen)
  if (NO_GPU) check(`${what}, drawn within five`, seen.drawn > 0 && seen.drawn < DRAWN_MS, seen)
}

export const ms = ({ first, drawn, whole }: Opened): string =>
  NO_GPU ? `${first} (drawn ${drawn}, no GPU) / ${whole}` : `${first} / ${whole}`

export const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))))

export const hold = (page: Page, on: boolean) => page.evaluate((on) => void ((window as unknown as { held: boolean }).held = on), on)
export const holdable = (context: BrowserContext) =>
  context.addInitScript(() => {
    const next = window.requestAnimationFrame.bind(window)
    const at = window as unknown as { held?: boolean }
    at.held = true
    window.requestAnimationFrame = (run) => (at.held && document.querySelector("[data-rich-editor], [data-doc-text], [data-file-text]") ? 0 : next(run))
  })

export const pressAgain = (button: Locator, root: string, row: number, top: number) =>
  timed(button, root, `row ${row} with`, { ...NEVER, off: 0 }, () => button.evaluate(
    async (el, [root, row, top]) => {
      const from = performance.now()
      const seen = { drawn: 0, whole: 0, off: 0 }
      ;(el as HTMLElement).click()
      while (!seen.whole && performance.now() - from < 20_000) {
        await new Promise(requestAnimationFrame)
        const box = [...document.querySelectorAll<HTMLElement>(root)].find((one) => one.getClientRects().length)
        const li = [...(box?.querySelectorAll("li") ?? [])].find((one) => one.textContent?.startsWith(`row ${row} `))
        if (!box || !li) continue
        const off = Math.abs(Math.round(li.getBoundingClientRect().top - box.getBoundingClientRect().top - top))
        await new Promise((done) => setTimeout(done))
        seen.drawn ||= Math.round(performance.now() - from)
        seen.off = Math.max(seen.off, off)
        if (box.textContent?.includes("last words") && !box.querySelector("[data-gap]")) seen.whole = Math.round(performance.now() - from)
      }
      return seen
    },
    [root, row, top] as const,
  ))
