import { BrowserWindow, app, ipcMain } from "electron"
import { BrowserManager } from "../../../rove-desktop/src/browser/browser-manager"
import { registerBrowserRendererIpc } from "../../../rove-desktop/src/browser/browser-renderer-ipc"

const { MARKUP_URL: url = "", MARKUP_DATA: data = "", MARKUP_PRELOAD: preload = "" } = process.env
const { origin } = new URL(url)

app.setPath("userData", data)
app.dock?.hide()
for (const channel of ["rove-term:available", "rove-term:force-enabled"])
  ipcMain.on(channel, (event) => {
    event.returnValue = false
  })
app.on("window-all-closed", () => {})
process.stdin.on("close", () => app.exit()).resume()
void app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1500,
    height: 900,
    show: false,
    ...(process.platform === "linux" ? {} : { focusable: false, opacity: 0, skipTaskbar: true }),
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  })
  win.showInactive()
  process.stdin.on("data", (chunk) => {
    for (const line of String(chunk).split("\n")) {
      const [ask, wide, tall] = line.trim().split(" ")
      if (ask === "size") win.setContentSize(Number(wide), Number(tall))
      if (ask === "views")
        console.log(`views ${JSON.stringify(win.contentView.children.map((view) => ({ ...view.getBounds(), shown: view.getVisible() })))}`)
    }
  })
  const manager = new BrowserManager(console.log)
  registerBrowserRendererIpc(manager, () => origin)
  manager.setWindow(win, origin)
  await win.loadURL("about:blank")
  console.log("host ready")
})
