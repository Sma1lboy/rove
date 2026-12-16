import type { Page } from "@playwright/test"

export async function expectExternalOnBotSide(page: Page): Promise<void> {
  const lefts = await page.evaluate(() =>
    ["Nightly build 41", "Noted: build 41"].map((text) => {
      const entry = [...document.querySelectorAll("[data-tp-part=entry]")].find((e) => e.textContent?.includes(text))
      return entry?.querySelector("[data-tp-part=entry-text]")?.getBoundingClientRect().left ?? null
    }),
  )
  if (lefts[0] === null || lefts[0] !== lefts[1])
    throw new Error(`an External message is not in the bot's column: ${JSON.stringify(lefts)}`)
}
