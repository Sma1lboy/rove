import { afterEach, expect, setSystemTime, test } from "bun:test"
import { EventEmitter } from "node:events"
import type { BrowserWindow } from "electron"
import { CRASHED_AGAIN_WITHIN_MS, reloadAfterCrash } from "../src/shell/page-crash"

afterEach(() => {
  setSystemTime()
})

function opened(systemLanguage = "en-US") {
  const seen = { reloads: 0, asked: [] as string[], quitting: false, destroyed: false }
  let dead = false
  let press = () => {}
  const page = Object.assign(new EventEmitter(), {
    isCrashed: () => dead,
    reload: () => {
      dead = false
      seen.reloads++
    },
  })
  reloadAfterCrash({ webContents: page, isDestroyed: () => seen.destroyed } as unknown as BrowserWindow, {
    quitting: () => seen.quitting,
    systemLanguage: () => systemLanguage,
    ask: (_detail, buttons, message) => {
      seen.asked.push(`${message} / ${buttons.join()}`)
      return new Promise<void>((done) => {
        press = done
      })
    },
    log: () => {},
  })
  return {
    seen,
    gone: (reason = "crashed") => {
      dead = true
      page.emit("render-process-gone", {}, { reason, exitCode: 4 })
    },
    language: (shown: string) => page.emit("ipc-message", {}, "rove-desktop:language", shown),
    press: async () => {
      press()
      await Bun.sleep(0)
    },
  }
}

test("the first crash reloads the window, a second one soon after asks and waits for the button", async () => {
  setSystemTime(new Date(1_000_000))
  const { seen, gone, press } = opened()
  gone()
  expect(seen).toMatchObject({ reloads: 1, asked: [] })
  gone()
  await Bun.sleep(0)
  expect(seen).toMatchObject({ reloads: 1, asked: ["This window crashed again / Reload"] })
  await press()
  expect(seen.reloads).toBe(2)
  gone()
  expect(seen.reloads).toBe(2)
  expect(seen.asked).toHaveLength(2)
})

test("a crash long after the last one reloads without asking", () => {
  setSystemTime(new Date(1_000_000))
  const { seen, gone } = opened()
  gone()
  setSystemTime(new Date(1_000_000 + CRASHED_AGAIN_WITHIN_MS))
  gone()
  expect(seen).toMatchObject({ reloads: 2, asked: [] })
})

test("closing the window, quitting or a clean exit reloads nothing", () => {
  const { seen, gone } = opened()
  gone("clean-exit")
  seen.quitting = true
  gone()
  seen.quitting = false
  seen.destroyed = true
  gone()
  expect(seen).toMatchObject({ reloads: 0, asked: [] })
})

test("the message is in the language the page showed, or the computer's before the page said", () => {
  const chosen = opened("en-US")
  chosen.language("zh-CN")
  const system = opened("zh-CN")
  for (const window of [chosen, system]) {
    window.gone()
    window.gone()
    expect(window.seen.asked).toEqual(["这个窗口又崩溃了 / 重新加载"])
  }
})
