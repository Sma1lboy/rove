import type { Page } from "@playwright/test"

export const shots = process.env.ROVE_RICH_EDITOR_SHOTS
export const TEXT = "[data-rich-editor] .ProseMirror"

const mac = process.platform === "darwin"
export const LINE_START = mac ? "Meta+ArrowLeft" : "Home"
export const LINE_END = mac ? "Meta+ArrowRight" : "End"

export type Held = { richDoc: { text(): string; change(edit: (text: string) => string): void } }
export const saved = (page: Page) => page.evaluate(() => (window as unknown as Held).richDoc.text())

export type Check = (ok: boolean, text: string) => void
export type At = (words: string) => Promise<void>
export type ExpectText = (part: string, what: string) => Promise<void>

export const settleTo = (page: Page, want: string, timeout = 4000) =>
  page
    .waitForFunction((want) => (window as unknown as Held).richDoc.text() === want, want, { timeout })
    .then(
      () => true,
      () => false,
    )

export const settled = (page: Page, part: string) =>
  page
    .waitForFunction((part) => (window as unknown as Held).richDoc.text().includes(part), part, { timeout: 4000 })
    .then(
      () => true,
      () => false,
    )
