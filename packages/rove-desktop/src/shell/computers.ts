import { type BrowserWindow, ipcMain } from "electron"

let remoteOrigin: string | null = null

export function remoteTarget(url: unknown): URL | null {
  if (typeof url !== "string") return null
  try {
    const target = new URL(url)
    return target.protocol === "https:" || target.protocol === "http:" ? target : null
  } catch {
    return null
  }
}

export function fromRemote(url: string | undefined): boolean {
  if (!remoteOrigin || !url) return false
  try {
    return new URL(url).origin === remoteOrigin
  } catch {
    return false
  }
}

export function watchComputers(deps: {
  window: () => BrowserWindow | null
  home: () => string | undefined
  fromPage: (url: string | undefined) => boolean
  log: (message: string) => void
}): void {
  ipcMain.handle("rove-computers:open", (event, url: unknown) => {
    const win = deps.window()
    const target = remoteTarget(url)
    if (!win || event.sender !== win.webContents || !deps.fromPage(event.senderFrame?.url) || !target) return false
    remoteOrigin = target.origin
    deps.log(`opening a paired computer through ${remoteOrigin}`)
    void win.loadURL(target.href)
    return true
  })
  ipcMain.handle("rove-computers:home", (event) => {
    const win = deps.window()
    const home = deps.home()
    if (!win || event.sender !== win.webContents || !home) return false
    void win.loadURL(home)
    return true
  })
}
