import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { BrowserWindow, Menu, type MenuItemConstructorOptions, app, dialog, screen, session, shell } from "electron"
import { type Started, findRove, redact, rememberRove, start } from "./bridge"
import { type BrowserIpcServer, startBrowserIpcServer } from "./browser-ipc"
import { BrowserManager } from "./browser-manager"
import { registerBrowserRendererIpc } from "./browser-renderer-ipc"
import { openLog, watchMemory, writeLog } from "./memory-log"
import { findUpdate } from "./self-update"
import { type Setup, openSetup } from "./setup"

const APP_NAME = "Rove"
const PAPER = "#141413"
const DOCS_URL = "https://docs.rove.run"

const log = (message: string): void => {
  const line = redact(message)
  console.error(`[rove-desktop] ${line}`)
  writeLog(line)
}
const logFile = () => join(app.getPath("logs"), "desktop.log")

let bridge: Started | null = null
let win: BrowserWindow | null = null
let quitting = false
let setup: Setup | null = null
let booting: Promise<void> | null = null
let lockedOrigin: string | null = null
let webContentsGuardInstalled = false
const browserManager = new BrowserManager(log)
let browserIpc: BrowserIpcServer | null = null

const binFile = () => join(app.getPath("userData"), "rove-binary.txt")
const stateFile = () => join(app.getPath("userData"), "window.json")
const skippedFile = () => join(app.getPath("userData"), "skipped-update.txt")

interface Bounds {
  readonly x?: number
  readonly y?: number
  readonly width: number
  readonly height: number
  readonly maximized: boolean
}

function savedBounds(): Bounds {
  try {
    const saved = JSON.parse(readFileSync(stateFile(), "utf8")) as Partial<Bounds>
    const width = Math.max(900, Math.round(saved.width ?? 1440))
    const height = Math.max(600, Math.round(saved.height ?? 900))
    const visible =
      typeof saved.x === "number" &&
      typeof saved.y === "number" &&
      screen
        .getAllDisplays()
        .some(
          ({ workArea: a }) =>
            saved.x! >= a.x - 40 && saved.x! < a.x + a.width && saved.y! >= a.y - 40 && saved.y! < a.y + a.height,
        )
    return { ...(visible ? { x: saved.x, y: saved.y } : {}), width, height, maximized: saved.maximized === true }
  } catch {
    return { width: 1440, height: 900, maximized: false }
  }
}

function rememberBounds(window: BrowserWindow): void {
  const write = () => {
    const bounds = window.isMaximized() ? window.getNormalBounds() : window.getBounds()
    const next: Bounds = { ...bounds, maximized: window.isMaximized() }
    try {
      writeFileSync(stateFile(), `${JSON.stringify(next)}\n`, "utf8")
    } catch {}
  }
  window.on("resized", write)
  window.on("moved", write)
  window.on("maximize", write)
  window.on("unmaximize", write)
}

function lockDown(origin: string): void {
  lockedOrigin = origin
  const ours = (url: string | undefined): boolean => {
    if (!url || !lockedOrigin) return false
    try {
      return new URL(url).origin === lockedOrigin
    } catch {
      return false
    }
  }
  const allowed = new Set(["notifications", "clipboard-read", "clipboard-sanitized-write"])
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(allowed.has(permission) && ours(details.requestingUrl))
  })
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    return allowed.has(permission) && ours(requestingOrigin)
  })
  if (!webContentsGuardInstalled) {
    webContentsGuardInstalled = true
    app.on("web-contents-created", (_event, contents) => {
      contents.on("will-attach-webview", (event) => event.preventDefault())
      if (contents.session !== session.defaultSession) return
      contents.setWindowOpenHandler(({ url }) => {
        if (!ours(url)) void shell.openExternal(url)
        return { action: "deny" }
      })
    })
  }
}

const WIN_OVERLAY_CSS = `
.app::before { content: ""; position: absolute; inset: 0 0 auto; height: 34px; pointer-events: none; -webkit-app-region: drag; }
:is(button, a, input, select, textarea, [role="button"], [contenteditable]) { -webkit-app-region: no-drag; }
:is(.workspace, .side-col:not(:first-child)) { padding-top: 34px !important; }
`

function createWindow(started: Started): void {
  const bounds = savedBounds()
  win = new BrowserWindow({
    ...bounds,
    minWidth: 900,
    minHeight: 600,
    title: APP_NAME,
    backgroundColor: PAPER,
    show: false,
    ...(process.platform === "darwin"
      ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 14, y: 13 } }
      : process.platform === "win32"
        ? {
            titleBarStyle: "hidden" as const,
            titleBarOverlay: { color: "#00000000", symbolColor: "#a8a499", height: 34 },
          }
        : { autoHideMenuBar: false }),
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  })
  if (bounds.maximized) win.maximize()
  lockDown(started.origin)
  browserManager.setWindow(win, started.origin)
  registerBrowserRendererIpc(browserManager, () => bridge?.origin ?? lockedOrigin)
  win.once("ready-to-show", () => win?.show())
  const fallback = setTimeout(() => win?.show(), 5_000)
  win.once("closed", () => clearTimeout(fallback))
  win.webContents.on("did-fail-load", (_event, code, description) => log(`page failed to load: ${code} ${description}`))
  if (process.platform === "win32") {
    win.webContents.on("dom-ready", () => void win?.webContents.insertCSS(WIN_OVERLAY_CSS))
  }
  if (process.platform === "darwin") {
    const markShell = () => {
      const shell = win?.isFullScreen() ? "mac-full" : "mac-inset"
      void win?.webContents.executeJavaScript(`document.documentElement.dataset.shell = "${shell}"`)
    }
    win.webContents.on("dom-ready", markShell)
    win.on("enter-full-screen", markShell)
    win.on("leave-full-screen", markShell)
  }
  if (process.env.ROVE_DESKTOP_DEBUG) {
    win.webContents.on("console-message", (event) => log(`page: ${event.message}`))
  }
  win.on("page-title-updated", (_event, title) => {
    app.setBadgeCount(Number(/^\((\d+)\)/.exec(title)?.[1] ?? 0))
  })
  smokeTest(win)
  win.on("closed", () => {
    browserManager.setWindow(null, bridge?.origin ?? null)
    win = null
    if (!quitting && process.platform !== "darwin") app.quit()
  })

  function smokeTest(window: BrowserWindow): void {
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

  rememberBounds(win)
  void win.loadURL(started.url)
  win.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin === started.origin) return
    event.preventDefault()
    void shell.openExternal(url)
  })
}

function explain(text: string, buttons: string[], message = "Rove could not start."): Promise<number> {
  const options = {
    type: "warning" as const,
    title: APP_NAME,
    message,
    detail: text,
    buttons,
    defaultId: 0,
    cancelId: buttons.length - 1,
  }
  return win
    ? dialog.showMessageBox(win, options).then((r) => r.response)
    : dialog.showMessageBox(options).then((r) => r.response)
}

async function chooseBinary(): Promise<string | null> {
  const picked = await dialog.showOpenDialog({
    title: "Choose the rove program",
    message: "Pick the rove executable (usually ~/.bun/bin/rove or /opt/homebrew/bin/rove)",
    properties: ["openFile", "showHiddenFiles"],
    buttonLabel: "Use this",
  })
  const path = picked.filePaths[0]
  if (picked.canceled || !path) return null
  rememberRove(binFile(), path)
  return path
}

async function boot(): Promise<void> {
  let bin = findRove(binFile())
  log(bin ? `rove: ${bin}` : "rove: not found")
  if (!bin) {
    setup ??= openSetup({ find: () => findRove(binFile()), choose: chooseBinary, log })
    bin = await setup.bin
    if (!bin) return app.quit()
    log(`rove: ${bin}`)
  }
  try {
    const started = Date.now()
    bridge = await start({ bin })
    log(`bridge up on ${bridge.origin} in ${Date.now() - started}ms`)
  } catch (err) {
    const detail = redact(err instanceof Error ? err.message : String(err))
    const choice = await explain(detail, ["Try again", "Choose rove…", "Quit"])
    if (choice === 0) return boot()
    if (choice === 1) {
      const picked = await chooseBinary()
      if (picked) return boot()
    }
    return app.quit()
  }
  keepUp(bin, bridge)
  if (!browserIpc) {
    try {
      browserIpc = await startBrowserIpcServer(browserManager, { log })
    } catch (err) {
      log(`browser IPC failed to start: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  createWindow(bridge)
  log("window created")
  setup?.close()
  setup = null
}

function keepUp(bin: string, running: Started): void {
  running.onExit(async () => {
    if (quitting) return
    const port = Number(new URL(running.origin).port)
    log(`bridge exited; restarting on ${port}`)
    let lastError = ""
    for (const wait of [500, 1_000, 2_000, 4_000, 8_000]) {
      await new Promise((resolve) => setTimeout(resolve, wait))
      if (quitting) return
      try {
        bridge = await start({ bin, port, attempts: 1 })
        log(`bridge back on ${bridge.origin}`)
        return keepUp(bin, bridge)
      } catch (err) {
        lastError = redact(err instanceof Error ? err.message : String(err))
      }
    }
    const choice = await explain(lastError, ["Restart", "Quit"], "The Rove bridge stopped and did not come back.")
    if (choice === 0) relaunch()
    else app.quit()
  })
}

function buildMenu(): void {
  const isMac = process.platform === "darwin"
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: APP_NAME,
            submenu: [
              { role: "about" as const },
              { label: "Check for Updates…", click: () => void checkForUpdate(true) },
              { type: "separator" as const },
              { label: "Set Rove program…", click: () => void chooseBinary().then((p) => p && relaunch()) },
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        { role: "close" as const },
        ...(isMac ? [] : [{ type: "separator" as const }, { role: "quit" as const }]),
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" as const },
        { role: "redo" as const },
        { type: "separator" as const },
        { role: "cut" as const },
        { role: "copy" as const },
        { role: "paste" as const },
        { role: "selectAll" as const },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" as const },
        { role: "forceReload" as const },
        { role: "toggleDevTools" as const },
        { type: "separator" as const },
        { role: "resetZoom" as const },
        { role: "zoomIn" as const },
        { role: "zoomOut" as const },
        { type: "separator" as const },
        { role: "togglefullscreen" as const },
      ],
    },
    {
      label: "Window",
      submenu: [{ role: "minimize" as const }, { role: "zoom" as const }, { role: "front" as const }],
    },
    {
      label: "Help",
      submenu: [
        { label: "Docs and shortcuts", click: () => void shell.openExternal(DOCS_URL) },
        {
          label: "Open in the browser",
          click: () => bridge && void shell.openExternal(bridge.url.split("#")[0] ?? bridge.origin),
        },
        ...(isMac ? [] : [{ label: "Check for Updates…", click: () => void checkForUpdate(true) }]),
        { label: "Show log file", click: () => shell.showItemInFolder(logFile()) },
        { label: "Export diagnostics…", click: () => void exportDiagnostics() },
        ...(isMac ? [] : [{ type: "separator" as const }, { role: "about" as const }]),
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

async function exportDiagnostics(): Promise<void> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const picked = await dialog.showSaveDialog({
    defaultPath: join(app.getPath("downloads"), `rove-diagnostics-${stamp}.txt`),
  })
  if (picked.canceled || !picked.filePath) return
  const read = (path: string) => {
    try {
      return readFileSync(path, "utf8")
    } catch {
      return ""
    }
  }
  const page: unknown = await win?.webContents
    .executeJavaScript(`JSON.parse(localStorage.getItem("rove.crashLog") ?? "[]").join("\\n")`)
    .catch(() => "")
  const v = process.versions
  const parts = [
    `Rove Desktop ${app.getVersion()} electron ${v.electron} chrome ${v.chrome} ${process.platform}-${process.arch} ${process.getSystemVersion()}`,
    `gpu: ${JSON.stringify(app.getGPUFeatureStatus())}`,
    `== page ==\n${redact(typeof page === "string" ? page : "")}`,
    `== desktop.log ==\n${read(`${logFile()}.1`)}${read(logFile())}`,
  ]
  writeFileSync(picked.filePath, `${parts.join("\n\n")}\n`, "utf8")
  shell.showItemInFolder(picked.filePath)
}

async function checkForUpdate(asked: boolean): Promise<void> {
  const say = (message: string, detail: string, buttons: string[]) =>
    win
      ? dialog.showMessageBox(win, { message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1 })
      : dialog.showMessageBox({ message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1 })
  try {
    const update = await findUpdate(process.platform, process.arch)
    if (!update) {
      if (asked) await say("Rove Desktop is up to date", "", ["OK"])
      return
    }
    let skipped = ""
    try {
      skipped = readFileSync(skippedFile(), "utf8")
    } catch {}
    if (!asked && skipped === update.updated_at) return
    const day = new Date(update.updated_at).toLocaleDateString()
    const { response } = await say(
      "A newer Rove Desktop is available",
      `Built ${day}. Download it, quit Rove Desktop and install it over this one. Your sessions keep running.`,
      ["Download", "Later"],
    )
    if (response === 0) void shell.openExternal(update.browser_download_url)
    else writeFileSync(skippedFile(), update.updated_at, "utf8")
  } catch (err) {
    log(`update check: ${err instanceof Error ? err.message : String(err)}`)
    if (asked) await say("Could not check for updates", err instanceof Error ? err.message : String(err), ["OK"])
  }
}

function relaunch(): void {
  app.relaunch()
  app.exit(0)
}

function showWindow(): void {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  } else if (bridge) createWindow(bridge)
  else startOnce()
}

function startOnce(): void {
  booting ??= boot().finally(() => {
    booting = null
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on("second-instance", showWindow)
  app.on("child-process-gone", (_event, gone) => writeLog(`gone: ${gone.type} ${gone.reason} exit=${gone.exitCode}`))
  app.setName(APP_NAME)
  app.setAboutPanelOptions({ applicationName: APP_NAME, applicationVersion: app.getVersion() })
  app.whenReady().then(() => {
    openLog(logFile())
    log(`start ${app.getVersion()} (electron ${process.versions.electron}, ${process.platform}-${process.arch})`)
    watchMemory(() => bridge?.pid)
    buildMenu()
    startOnce()
    if (app.isPackaged) {
      void checkForUpdate(false)
      setInterval(() => void checkForUpdate(false), 6 * 3_600_000).unref()
    }
  })
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) showWindow()
  })
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit()
  })
  app.on("before-quit", () => {
    quitting = true
    browserManager.dispose()
    void browserIpc?.close()
    browserIpc = null
    bridge?.stop()
  })
}
