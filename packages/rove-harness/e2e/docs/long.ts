import type { BrowserContext, Locator, Page } from "@playwright/test"

const ROWS = 7000
export const FIRST_ROWS_MS = 1000
export const DRAWN_MS = 5000
export const NO_GPU = process.env.ROVE_WALK_BROWSER === "webkit" && process.platform === "linux"
export const words = (i: number) =>
  `row ${i} with **bold**, \`code\` and 一些中文 in one line${i % 9 ? "" : ", long enough to wrap on a phone".repeat(3)}.`
const rows = (make: (i: number) => string) => Array.from({ length: ROWS }, (_, i) => make(i)).join("")
export const texts = {
  bullets: `# Long\n\n${rows((i) => `- ${words(i)}\n`)}\n## The end\n\nlast words\n`,
  paragraphs: `# Long\n\n${rows((i) => `${words(i)}\n\n`)}## The end\n\nlast words\n`,
}
export const press = (button: Locator, root: string): Promise<[number, number]> =>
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

export async function pressRows(button: Locator, root: string): Promise<{ first: number; drawn: number; whole: number }> {
  const laidOut = NO_GPU && button.evaluate(
    (el, [root, most]) =>
      new Promise<number>((done) => {
        el.addEventListener(
          "click",
          () => {
            const from = performance.now()
            const look = () => {
              const took = performance.now() - from
              const there = [...document.querySelectorAll<HTMLElement>(root)].some(
                (one) => one.textContent?.includes("row 5 with bold") && one.getBoundingClientRect().height > 0,
              )
              if (there || took > most) done(Math.round(took))
              else setTimeout(look, 16)
            }
            look()
          },
          { once: true },
        )
      }),
    [root, DRAWN_MS] as const,
  )
  const never = Bun.sleep(4 * DRAWN_MS).then(() => null)
  const seen = await Promise.race([press(button, root), never])
  const [drawn, whole] = seen ?? [4 * DRAWN_MS, 4 * DRAWN_MS]
  return { first: laidOut ? await laidOut : drawn, drawn, whole }
}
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
  button.evaluate(
    async (el, [root, row, top]) => {
      const from = performance.now()
      const seen = { first: 0, whole: 0, off: 0 }
      ;(el as HTMLElement).click()
      while (!seen.whole && performance.now() - from < 20_000) {
        await new Promise(requestAnimationFrame)
        const box = [...document.querySelectorAll<HTMLElement>(root)].find((one) => one.getClientRects().length)
        const li = [...(box?.querySelectorAll("li") ?? [])].find((one) => one.textContent?.startsWith(`row ${row} `))
        if (!box || !li) continue
        const off = Math.abs(Math.round(li.getBoundingClientRect().top - box.getBoundingClientRect().top - top))
        await new Promise((done) => setTimeout(done))
        seen.first ||= Math.round(performance.now() - from)
        seen.off = Math.max(seen.off, off)
        if (box.textContent?.includes("last words") && !box.querySelector("[data-gap]")) seen.whole = Math.round(performance.now() - from)
      }
      return seen
    },
    [root, row, top] as const,
  )
