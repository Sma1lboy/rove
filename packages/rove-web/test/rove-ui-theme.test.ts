import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { BUNDLED_THEME_JSONS } from "@sma1lboy/rove-core/theme/bundled.ts"
import { resolveThemeSlotHex } from "@sma1lboy/rove-core/theme/hex.ts"
import registry from "@sma1lboy/rove-ui/registry.json"
import { themeCss } from "@sma1lboy/rove-ui/scripts/theme-css.ts"
import { cssVars } from "../src/settings/prefs-theme.ts"

const read = (url: string) => readFileSync(new URL(url), "utf8")

test("theme.css, which the stylesheet imports, is what registry.json generates", () => {
  expect(read(import.meta.resolve("@sma1lboy/rove-ui/theme.css"))).toBe(themeCss())
})

test("the Rove colours other projects install are the claude theme's, light and dark", () => {
  const claude = BUNDLED_THEME_JSONS.claude
  const shadcnToRove = [
    ...read(import.meta.resolve("../src/tailwind.css")).matchAll(/^ {2}--([\w-]+): var\(--([\w-]+)\);$/gm),
  ]
  const item = registry.items.find((i) => i.name === "theme-rove")
  for (const mode of ["light", "dark"] as const) {
    const palette = Object.fromEntries(Object.keys(claude.theme).map((k) => [k, resolveThemeSlotHex(claude, k, mode)]))
    const rove = cssVars(palette as never, { focusAccent: "primary", colorblind: "off" })
    const installed: Record<string, string | undefined> = item?.cssVars?.[mode] ?? {}
    const checked = shadcnToRove.filter(([, shadcn, own]) => shadcn in installed && `--${own}` in rove)
    expect(checked.length).toBeGreaterThan(8)
    for (const [, shadcn, own] of checked) expect([shadcn, installed[shadcn]]).toEqual([shadcn, rove[`--${own}`]])
  }
})
