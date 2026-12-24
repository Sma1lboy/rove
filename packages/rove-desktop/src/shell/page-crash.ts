import type { BrowserWindow } from "electron"

export const CRASHED_AGAIN_WITHIN_MS = 60_000

const WORDS = {
  en: {
    message: "This window crashed again",
    detail: "It was reloaded a moment ago. Your sessions keep running.",
    reload: "Reload",
  },
  zh: {
    message: "这个窗口又崩溃了",
    detail: "刚才已经重新加载过一次。你的会话还在运行。",
    reload: "重新加载",
  },
}

export function reloadAfterCrash(
  win: BrowserWindow,
  deps: {
    readonly quitting: () => boolean
    readonly systemLanguage: () => string
    readonly ask: (detail: string, buttons: string[], message: string) => Promise<unknown>
    readonly log: (message: string) => void
  },
): void {
  const page = win.webContents
  const closing = () => deps.quitting() || win.isDestroyed()
  let language: string | null = null
  let reloadedAt = Number.NEGATIVE_INFINITY
  let asking = false
  page.on("ipc-message", (_event, channel, shown: unknown) => {
    if (channel === "rove-desktop:language" && typeof shown === "string") language = shown
  })
  page.on("render-process-gone", async (_event, { reason, exitCode }) => {
    if (reason === "clean-exit" || closing()) return
    deps.log(`page gone: ${reason} exit=${exitCode}`)
    if (asking) return
    if (Date.now() - reloadedAt < CRASHED_AGAIN_WITHIN_MS) {
      asking = true
      const words = WORDS[(language || deps.systemLanguage()).startsWith("zh") ? "zh" : "en"]
      await deps.ask(words.detail, [words.reload], words.message)
      asking = false
      if (closing() || !page.isCrashed()) return
    }
    reloadedAt = Date.now()
    page.reload()
  })
}
