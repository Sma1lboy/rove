import type { BrowserWindow } from "electron"

export function reportWindowFocus(win: BrowserWindow): void {
  const mark = () =>
    void win.webContents
      .executeJavaScript(
        `document.documentElement.dataset.windowFocused = "${win.isFocused()}"; dispatchEvent(new Event("rove-window-focus"))`,
      )
      .catch(() => undefined)
  win.webContents.on("dom-ready", mark)
  win.on("focus", mark)
  win.on("blur", mark)
}
