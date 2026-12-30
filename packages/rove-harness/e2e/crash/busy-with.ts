import type { Page } from "@playwright/test"

interface Frame {
  readonly functionName: string
  readonly url: string
  readonly location: { readonly lineNumber: number; readonly columnNumber: number }
}

export async function watchBusy(page: Page): Promise<() => Promise<string>> {
  if (page.context().browser()?.browserType().name() !== "chromium") return async () => "no debugger in this browser"
  const debug = await page.context().newCDPSession(page)
  return async () => {
    const stack = new Promise<string>((said) => {
      debug.once("Debugger.paused", ({ callFrames }) =>
        said((callFrames as Frame[]).slice(0, 14).map((f) => `${f.functionName || "?"} ${f.url.split("/").pop()}:${f.location.lineNumber + 1}:${f.location.columnNumber + 1}`).join(" < ")),
      )
    })
    void debug.send("Debugger.enable").then(() => debug.send("Debugger.pause")).catch(() => {})
    return Promise.race([stack, Bun.sleep(8000).then(() => "no script is running, or the process does not answer at all")])
  }
}
