import { writeFileSync } from "node:fs"
import { type BrowserWindow, app } from "electron"
import { redact } from "./bridge"

export function smokeTest(window: BrowserWindow, log: (message: string) => void): void {
  const target = process.env.ROVE_DESKTOP_SMOKE
  if (!target) return
  const task = Number(process.env.ROVE_DESKTOP_SMOKE_TASK ?? "")
  window.webContents.once("did-finish-load", () => {
    setTimeout(() => {
      const open = Number.isInteger(task) && task > 0
      void window.webContents
        .executeJavaScript(
          open
            ? `(() => {
                const rows = [...document.querySelectorAll("[data-rail-body] button")];
                rows[${task - 1}]?.click();
                return "clicked ${task}";
              })()`
            : `"no task"`,
        )
        .then(() => new Promise((resolve) => setTimeout(resolve, open ? 9_000 : 0)))
        .then(() =>
          window.webContents.executeJavaScript(
            `JSON.stringify({
          title: document.title,
          rail: document.querySelectorAll("[data-rail-body] button").length,
          terminals: document.querySelectorAll(".xterm").length,
          canvases: document.querySelectorAll(".xterm canvas").length,
          rows: document.querySelectorAll(".xterm-rows div").length,
          dpr: window.devicePixelRatio,
          text: (document.body.innerText || "").slice(0, 160),
        })`,
          ),
        )
        .then(async (facts: string) => {
          const image = await window.webContents.capturePage()
          writeFileSync(target, image.toPNG())
          log(`smoke: ${facts} badge=${app.getBadgeCount()}`)
          log(`smoke: wrote ${target}`)
        })
        .catch((err: unknown) => log(`smoke failed: ${redact(err instanceof Error ? err.message : String(err))}`))
        .finally(() => app.quit())
    }, 6_000)
  })
}
