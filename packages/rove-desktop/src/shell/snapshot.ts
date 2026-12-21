import { type ChildProcess, execFile, spawn } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  type BrowserWindow,
  ClipboardItem,
  app,
  clipboard,
  ipcMain,
  nativeImage,
  shell,
  systemPreferences,
} from "electron"
import {
  DEFAULTS,
  type SnapshotCapture,
  type SnapshotSettings,
  type SnapshotWindow,
  cleanSettings,
  fileStem,
  snapshotNotes,
} from "./snapshot-notes"

const MAX_EDGE = 2000
const SOUND = "/System/Library/Components/CoreAudio.component/Contents/SharedSupport/SystemSounds/system/Grab.aif"

const helperPath = () =>
  app.isPackaged ? join(process.resourcesPath, "rove-snapshot") : join(app.getAppPath(), "dist", "bin", "rove-snapshot")

function screencapture(windowId: number, out: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      "/usr/sbin/screencapture",
      ["-l", String(windowId), "-o", "-x", "-t", "png", out],
      { timeout: 15_000 },
      (err) => (err ? reject(err) : resolve()),
    )
  })
}

async function grab(w: SnapshotWindow): Promise<Buffer> {
  const out = join(tmpdir(), `rove-snapshot-${process.pid}-${Date.now()}.png`)
  try {
    await screencapture(w.windowId, out)
    const raw = await readFile(out)
    const image = nativeImage.createFromBuffer(raw)
    if (image.isEmpty()) throw new Error("macOS returned an empty screenshot")
    const { width, height } = image.getSize()
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height))
    return scale < 1
      ? image.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: "best" }).toPNG()
      : raw
  } finally {
    void rm(out, { force: true })
  }
}

export function watchSnapshots(deps: {
  window: () => BrowserWindow | null
  fromPage: (url: string | undefined) => boolean
  show: () => void
  log: (message: string) => void
}): () => void {
  if (process.platform !== "darwin") return () => {}
  const file = join(app.getPath("userData"), "snapshot.json")
  let settings = DEFAULTS
  try {
    settings = cleanSettings(JSON.parse(readFileSync(file, "utf8")))
  } catch {}
  let child: ChildProcess | null = null
  let busy = false

  const permissions = () => ({
    screen: systemPreferences.getMediaAccessStatus("screen"),
    accessibility: systemPreferences.isTrustedAccessibilityClient(false),
  })
  const state = () => ({ settings, permissions: permissions(), available: existsSync(helperPath()) })

  const deliver = (capture: SnapshotCapture) => {
    const win = deps.window()
    if (win && deps.fromPage(win.webContents.getURL())) {
      deps.show()
      app.focus({ steal: true })
      win.webContents.send("rove-snapshot:captured", capture)
      return
    }
    const item: Record<string, Blob | string> = {
      "image/png": new Blob([new Uint8Array(capture.png)], { type: "image/png" }),
    }
    if (capture.notes) item["text/plain"] = capture.notes.markdown
    void clipboard.write([new ClipboardItem(item)]).catch((err) => deps.log(`snapshot clipboard: ${err}`))
    deps.show()
  }

  const onWindow = async (w: SnapshotWindow) => {
    if (busy) return
    busy = true
    try {
      if (settings.sound) execFile("/usr/bin/afplay", [SOUND], () => {})
      const png = await grab(w)
      const name = fileStem(w)
      const markdown = snapshotNotes(w, new Date())
      deliver({
        app: w.app,
        png,
        imageName: `snapshot-${name}.png`,
        ...(markdown ? { notes: { name: `snapshot-${name}.md`, markdown } } : {}),
      })
      deps.log(`snapshot: ${w.app} (${png.length} bytes${markdown ? `, ${markdown.length} chars of text` : ""})`)
    } catch (err) {
      deps.log(`snapshot failed: ${err instanceof Error ? err.message : String(err)}`)
      deps.window()?.webContents.send("rove-snapshot:failed", permissions().screen === "granted" ? "capture" : "screen")
    } finally {
      busy = false
    }
  }

  const stop = () => {
    child?.kill()
    child = null
  }
  const start = () => {
    stop()
    if (!settings.enabled || !existsSync(helperPath())) return
    const args = ["watch", settings.modifier, String(process.pid), settings.includeText ? "1" : "0"]
    const proc = spawn(helperPath(), args, { stdio: ["ignore", "pipe", "pipe"] })
    child = proc
    let buffered = ""
    proc.stdout?.on("data", (chunk: Buffer) => {
      buffered += chunk.toString()
      const lines = buffered.split("\n")
      buffered = lines.pop() ?? ""
      for (const line of lines) {
        try {
          const msg = JSON.parse(line) as Partial<SnapshotWindow> & { skip?: string; ready?: boolean }
          if (typeof msg.windowId === "number") void onWindow(msg as SnapshotWindow)
        } catch {}
      }
    })
    proc.stderr?.on("data", (chunk: Buffer) => deps.log(`snapshot helper: ${chunk.toString().trim()}`))
    proc.once("exit", (code, signal) => {
      if (child !== proc) return
      child = null
      deps.log(`snapshot helper exited (${code ?? signal}); restarting in 2s`)
      setTimeout(() => child === null && start(), 2_000).unref()
    })
  }

  const guard = (url: string | undefined) => {
    if (!deps.fromPage(url)) throw new Error("unauthorized sender")
  }
  ipcMain.handle("rove-snapshot:get", (event) => {
    guard(event.senderFrame?.url)
    return state()
  })
  ipcMain.handle("rove-snapshot:set", (event, patch: unknown) => {
    guard(event.senderFrame?.url)
    const before = settings
    settings = cleanSettings({ ...settings, ...(patch && typeof patch === "object" ? patch : {}) })
    try {
      writeFileSync(file, `${JSON.stringify(settings)}\n`, "utf8")
    } catch {}
    const justAskedForText = settings.enabled && settings.includeText && !(before.enabled && before.includeText)
    if (justAskedForText) {
      systemPreferences.isTrustedAccessibilityClient(true)
    }
    start()
    return state()
  })
  ipcMain.handle("rove-snapshot:open-privacy", (event, pane: unknown) => {
    guard(event.senderFrame?.url)
    const anchor = pane === "accessibility" ? "Privacy_Accessibility" : "Privacy_ScreenCapture"
    void shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${anchor}`)
  })
  start()
  return stop
}
