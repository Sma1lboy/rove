import type { Page } from "@playwright/test"

export async function expectExternalOnBotSide(page: Page): Promise<void> {
  for (const text of ["Nightly build 41", "Noted: build 41"])
    await page.locator("[data-tp-part=entry]").filter({ hasText: text }).first().waitFor({ timeout: 5_000 })
  const lefts = await page.evaluate(() =>
    ["Nightly build 41", "Noted: build 41"].map((text) => {
      const entry = [...document.querySelectorAll("[data-tp-part=entry]")].find((e) => e.textContent?.includes(text))
      return entry?.querySelector("[data-tp-part=entry-text]")?.getBoundingClientRect().left ?? null
    }),
  )
  if (lefts[0] === null || lefts[0] !== lefts[1])
    throw new Error(`an External message is not in the bot's column: ${JSON.stringify(lefts)}`)
  await expectExternalBadgeIsIconAndName(page)
}

export async function expectExternalBadgeIsIconAndName(page: Page): Promise<void> {
  const badge = await page.evaluate(() => {
    const via = [...document.querySelectorAll<HTMLElement>("[data-tp-part=entry-via]")].find((e) =>
      e.textContent?.includes("Nightly CI"),
    )
    if (!via) return null
    const shown = [...via.childNodes]
      .filter((n) => !(n instanceof HTMLElement && n.classList.contains("sr-only")))
      .map((n) => n.textContent ?? "")
      .join("")
      .trim()
    const icon = via.querySelector("svg")?.getBoundingClientRect().left ?? Number.NaN
    const text = via.closest("[data-tp-part=entry]")?.querySelector("[data-tp-part=entry-text]")
    return {
      shown,
      border: getComputedStyle(via).borderTopWidth,
      iconFirst: via.firstElementChild?.tagName.toLowerCase() === "svg",
      iconOffset: icon - (text?.getBoundingClientRect().left ?? Number.NaN),
    }
  })
  if (!badge || badge.shown !== "Nightly CI" || badge.border !== "0px" || !badge.iconFirst || badge.iconOffset !== 0)
    throw new Error(`an External message badge is not the inbox icon and its channel name: ${JSON.stringify(badge)}`)
}
