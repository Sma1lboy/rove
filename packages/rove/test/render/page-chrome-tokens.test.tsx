/** @jsxImportSource @opentui/react */

import { afterEach, expect, test } from "bun:test"
import type { CapturedFrame } from "@opentui/core"
import { currentLang, setLocaleLang } from "@sma1lboy/rove-core/i18n/index.ts"
import { UpdatePage } from "../../src/tui-react/component/update-page"
import { setTransparentBackground } from "../../src/tui-react/context/theme"
import { BUNDLED_THEMES, DEFAULT_THEME, applyDisplayOverlay, resolveTheme } from "../../src/tui/context/theme-core"
import { renderComponent, waitForFrameText } from "./harness"

const LANG = currentLang()
afterEach(() => {
  setLocaleLang(LANG)
  setTransparentBackground(true)
})

function tokens(transparent: boolean) {
  return applyDisplayOverlay(resolveTheme(BUNDLED_THEMES[DEFAULT_THEME], "dark"), "primary", transparent)
}

function spanWith(frame: CapturedFrame, needle: string) {
  return frame.lines.flatMap((line) => line.spans).find((span) => span.text.includes(needle))
}

async function withOfflineUpdatePage<T>(run: () => Promise<T>): Promise<T> {
  const prevFake = process.env.ROVE_FAKE_UPDATE ?? ""
  const realFetch = globalThis.fetch
  process.env.ROVE_FAKE_UPDATE = ""
  globalThis.fetch = (async () => {
    throw new Error("offline")
  }) as unknown as typeof fetch
  try {
    return await run()
  } finally {
    globalThis.fetch = realFetch
    process.env.ROVE_FAKE_UPDATE = prevFake
  }
}

async function cursorRow(transparent: boolean) {
  setTransparentBackground(transparent)
  const { spans } = await withOfflineUpdatePage(async () => {
    const handle = await renderComponent(<UpdatePage onClose={() => {}} />, { width: 74, height: 20 })
    await waitForFrameText(handle.frame, "could not reach the registry")
    return handle
  })
  const frame = await spans()
  expect(spanWith(frame, "▌")).toBeDefined()
  const row = spanWith(frame, "Close")
  expect(row).toBeDefined()
  expect(row?.bg?.toInts()).not.toEqual(tokens(transparent).primary.toInts())
  return row
}

test("the update page's cursor row has no fill in transparent mode", async () => {
  expect((await cursorRow(true))?.bg?.a ?? 0).toBe(0)
})

test("the update page's cursor row takes the shared element tint when opaque", async () => {
  expect((await cursorRow(false))?.bg?.toInts()).toEqual(tokens(false).backgroundElement.toInts())
})

test("the update page header's close hint is translated with its title", async () => {
  setLocaleLang("zh")
  const { frame } = await withOfflineUpdatePage(async () => {
    const handle = await renderComponent(<UpdatePage onClose={() => {}} />, { width: 74, height: 20 })
    await waitForFrameText(handle.frame, "ROVE 更新")
    return handle
  })
  const header = (await frame()).split("\n").find((line) => line.includes("ROVE 更新"))
  expect(header).toBeDefined()
  expect(header).toContain("关闭")
  expect(header).not.toContain("q / esc close")
})
