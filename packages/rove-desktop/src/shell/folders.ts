import { statSync } from "node:fs"
import { homedir } from "node:os"
import { type BrowserWindow, type OpenDialogOptions, app, dialog, ipcMain } from "electron"

export function watchFolders(deps: {
  window: () => BrowserWindow | null
  fromPage: (url: string | undefined) => boolean
  show: () => void
}): void {
  let pending: string | null = null
  ipcMain.handle("rove-desktop:pick-folder", async (event, start: unknown) => {
    if (!deps.fromPage(event.senderFrame?.url)) throw new Error("unauthorized sender")
    const defaultPath = typeof start === "string" ? start.replace(/^~(?=\/|$)/, homedir()) : homedir()
    const options: OpenDialogOptions = { defaultPath, properties: ["openDirectory", "createDirectory"] }
    const win = deps.window()
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return picked.canceled ? null : (picked.filePaths[0] ?? null)
  })
  ipcMain.handle("rove-desktop:take-folder", (event) => {
    if (!deps.fromPage(event.senderFrame?.url)) throw new Error("unauthorized sender")
    const path = pending
    pending = null
    return path
  })
  app.on("open-file", (event, path) => {
    event.preventDefault()
    try {
      if (!statSync(path).isDirectory()) return
    } catch {
      return
    }
    const win = deps.window()
    if (win && !win.webContents.isLoading()) win.webContents.send("rove-desktop:open-folder", path)
    else pending = path
    deps.show()
  })
}
