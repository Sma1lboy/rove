import { BrowserWindow, app } from "electron"
import { startBrowserIpcServer } from "../../../rove-desktop/src/browser/browser-ipc"
import { BrowserManager } from "../../../rove-desktop/src/browser/browser-manager"
import type { BrowserTabInfo } from "../../../rove-desktop/src/browser/browser-protocol"

const { PUBLISH_MODE: mode, PUBLISH_DATA: data = "", PUBLISH_SOCKET: socketPath } = process.env
const bounds = { x: 0, y: 0, width: 1180, height: 820 }

app.setPath("userData", data)
app.dock?.hide()
app.on("window-all-closed", () => {})
process.stdin.on("close", () => app.exit()).resume()
void app.whenReady().then(async () => {
  const win = new BrowserWindow({ ...bounds, show: false, focusable: false, opacity: 0, skipTaskbar: true })
  if (mode !== "window-hidden") win.showInactive()
  const manager = new BrowserManager(console.log)
  const send = win.webContents.send.bind(win.webContents)
  const front = async (tab: BrowserTabInfo) => {
    for (const other of manager.listTabs().tabs) if (other.id !== tab.id) manager.setVisible(other.id, false)
    await manager.attachPanelTab({ panelKey: `task:${tab.id}`, taskId: "task", url: tab.url, adoptTabId: tab.id })
    manager.setBounds(tab.id, bounds)
  }
  win.webContents.send = (channel, payload) => {
    if (channel === "rove-browser:reveal") void front(payload)
    if (channel === "rove-browser:closed") {
      const last = manager.listTabs().tabs.at(-1)
      if (last?.panelKey) void front(last)
    }
    send(channel, payload)
  }
  manager.setWindow(win, "http://127.0.0.1:1")
  await startBrowserIpcServer(manager, { socketPath })
  console.log("host ready")
})
