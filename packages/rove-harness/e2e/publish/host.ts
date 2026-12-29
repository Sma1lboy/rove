import { existsSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { BrowserWindow, app, nativeImage } from "electron"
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
  setInterval(async () => {
    if (!existsSync(join(data, "presence.ask"))) return
    rmSync(join(data, "presence.ask"))
    const shots = await manager.presence.capture()
    const inked = (png: Buffer | null) =>
      !!png && nativeImage.createFromBuffer(png).toBitmap().some((byte, i) => i % 4 === 3 && byte > 0)
    const drawn = { cursor: inked(shots.cursor), hud: inked(shots.hud) }
    writeFileSync(join(data, "presence.json"), JSON.stringify({ ...manager.presence.info(), drawn }))
  }, 50)
  await startBrowserIpcServer(manager, { socketPath })
  console.log("host ready")
})
