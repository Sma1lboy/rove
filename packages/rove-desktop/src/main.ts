import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { BrowserWindow, Menu, app, dialog, ipcMain, screen, session, shell } from "electron"
import { type BrowserIpcServer, startBrowserIpcServer } from "./browser/browser-ipc"
import { BrowserManager } from "./browser/browser-manager"
import { isSafeExternalUrl } from "./browser/browser-protocol"
import { registerBrowserRendererIpc } from "./browser/browser-renderer-ipc"
import { registerKeychainNativeDir } from "./browser/cookies/browser-keychain"
import { GhosttyManager } from "./ghostty/ghostty-manager"
import { registerGhosttyRendererIpc } from "./ghostty/ghostty-renderer-ipc"
import { type Started, findRove, preferredPortFor, redact, rememberRove, start } from "./shell/bridge"
import { fromRemote, watchComputers } from "./shell/computers"
import { exportDiagnostics } from "./shell/diagnostics"
import { registerDisclaimSearchDir, resolveDisclaimHelper } from "./shell/disclaim"
import { watchFolders } from "./shell/folders"
import { openLog, watchMemory, writeLog } from "./shell/memory-log"
import { type MenuKeys, chordSet, cleanKeys, commandItem, menuTemplate, pageOwns, sameKeys } from "./shell/menu-keys"
import { findUpdate } from "./shell/self-update"
import { type Setup, openSetup } from "./shell/setup"
import { watchSnapshots } from "./shell/snapshot"
import { reportWindowFocus } from "./shell/window-focus"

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
const ghosttyNativeDir = app.isPackaged
  ? join(process.resourcesPath, "native")
  : join(app.getAppPath(), "dist", "native")
registerKeychainNativeDir(ghosttyNativeDir)
const ghosttyManager = new GhosttyManager(log, ghosttyNativeDir)
let browserIpc: BrowserIpcServer | null = null
let menuKeys: MenuKeys = {}
let menuChords: ReadonlySet<string> = new Set()

function runCommand(id: string): void {
  if (id === "chat.tab.close" && browserManager.closeFocusedTab()) return
  if (win) win.webContents.send("rove-menu:command", id)
  else showWindow()
}

function fromPage(url: string | undefined): boolean {
  const origin = bridge?.origin ?? lockedOrigin
  if (!origin || !url) return false
  try {
    return new URL(url).origin === origin
  } catch {
    return false
  }
}

function openExternalSafe(url: string): void {
  if (isSafeExternalUrl(url)) void shell.openExternal(url)
}

function watchMenuKeys(): void {
  ipcMain.on("rove-menu:keys", (event, keys: unknown) => {
    if (!fromPage(event.senderFrame?.url)) return
    const next = cleanKeys(keys)
    if (sameKeys(menuKeys, next)) return
    menuKeys = next
    menuChords = chordSet(menuKeys)
    buildMenu()
  })
}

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
  let timer: ReturnType<typeof setTimeout> | null = null
  const flush = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (window.isDestroyed() || window.isFullScreen() || window.isMinimized()) return
    const bounds = window.isMaximized() ? window.getNormalBounds() : window.getBounds()
    const next: Bounds = { ...bounds, maximized: window.isMaximized() }
    try {
      writeFileSync(stateFile(), `${JSON.stringify(next)}\n`, "utf8")
    } catch {}
  }
  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(flush, 250)
  }
  window.on("resized", schedule)
  window.on("moved", schedule)
  window.on("maximize", flush)
  window.on("unmaximize", flush)
  window.once("close", flush)
}

function lockDown(origin: string): void {
  lockedOrigin = origin
  const ours = (url: string | undefined): boolean => fromPage(url)
  const shown = (url: string | undefined): boolean => fromPage(url) || fromRemote(url)
  const allowed = new Set(["notifications", "clipboard-read", "clipboard-sanitized-write"])
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(allowed.has(permission) && shown(details.requestingUrl))
  })
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    return allowed.has(permission) && shown(requestingOrigin)
  })
  if (!webContentsGuardInstalled) {
    webContentsGuardInstalled = true
    app.on("web-contents-created", (_event, contents) => {
      contents.on("will-attach-webview", (event) => event.preventDefault())
      if (contents.session !== session.defaultSession) return
      contents.setWindowOpenHandler(({ url }) => {
        if (!ours(url)) openExternalSafe(url)
        return { action: "deny" }
      })
    })
  }
}

function createWindow(started: Started): void {
  lockDown(started.origin)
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
        : {}),
    webPreferences: {
      preload: join(app.getAppPath(), "dist", "preload.js"),
      additionalArguments: [`--rove-local-origin=${started.origin}`, ...ghosttyManager.preloadArgs()],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  })
  if (process.platform === "linux") win.setMenuBarVisibility(false)
  if (bounds.maximized) win.maximize()
  browserManager.setWindow(win, started.origin)
  registerBrowserRendererIpc(browserManager, () => bridge?.origin ?? lockedOrigin)
  ghosttyManager.setWindow(win, started.url)
  registerGhosttyRendererIpc(ghosttyManager, () => bridge?.origin ?? lockedOrigin)
  const reveal = () => {
    clearTimeout(fallback)
    if (win && !win.isVisible()) win.show()
  }
  win.once("ready-to-show", reveal)
  const fallback = setTimeout(reveal, 5_000)
  win.once("closed", () => clearTimeout(fallback))
  let ignoringMenu = false
  win.webContents.on("before-input-event", (_event, input) => {
    const next = pageOwns(menuChords, input)
    if (next === ignoringMenu) return
    ignoringMenu = next
    win?.webContents.setIgnoreMenuShortcuts(next)
  })
  win.webContents.on("preload-error", (_event, path, err) => log(`preload failed (${path}): ${err.message}`))
  win.webContents.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return
    log(`page failed to load: ${code} ${description}`)
  })
  if (process.platform === "darwin" || process.platform === "win32") {
    const markShell = () => {
      const full = win?.isFullScreen() ?? false
      const shell =
        process.platform === "darwin" ? (full ? "mac-full" : "mac-inset") : full ? "win-full" : "win-overlay"
      void win?.webContents.executeJavaScript(`document.documentElement.dataset.shell = "${shell}"`)
    }
    win.webContents.on("dom-ready", markShell)
    win.on("enter-full-screen", markShell)
    win.on("leave-full-screen", markShell)
  }
  reportWindowFocus(win)
  if (process.env.ROVE_DESKTOP_DEBUG) win.webContents.on("console-message", (e) => log(`page: ${e.message}`))
  win.on("page-title-updated", (_e, title) => app.setBadgeCount(Number(/^\((\d+)\)/.exec(title)?.[1] ?? 0)))
  smokeTest(win)
  win.on("closed", () => {
    browserManager.setWindow(null, bridge?.origin ?? null)
    ghosttyManager.setWindow(null, null)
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
    if (fromPage(url) || fromRemote(url)) return
    event.preventDefault()
    openExternalSafe(url)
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
  let bin = await findRove(binFile())
  log(bin ? `rove: ${bin}` : "rove: not found")
  if (!bin) {
    setup ??= openSetup({ find: () => findRove(binFile()), choose: chooseBinary, log })
    bin = await setup.bin
    if (!bin) return app.quit()
    log(`rove: ${bin}`)
  }
  try {
    const started = Date.now()
    bridge = await start({ bin, preferredPort: preferredPortFor(app.getPath("userData")) })
    log(`bridge up on ${bridge.origin} in ${Date.now() - started}ms`)
  } catch (err) {
    const detail = redact(err instanceof Error ? err.message : String(err))
    log(`bridge failed: ${detail}`)
    if (process.env.ROVE_DESKTOP_SMOKE) return app.quit()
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
  setImmediate(() => ghosttyManager.prewarm())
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
  const template = menuTemplate({
    appName: APP_NAME,
    isMac: process.platform === "darwin",
    keys: menuKeys,
    run: runCommand,
    zoom: (step) => {
      const page = win?.webContents
      if (!page) return
      page.setZoomLevel(step === 0 ? 0 : page.getZoomLevel() + step * 0.5)
      browserManager.refreshBounds()
    },
    reload: (hard) =>
      browserManager.reloadFocusedTab(hard) ||
      (hard ? win?.webContents.reloadIgnoringCache() : win?.webContents.reload()),
    checkForUpdate: () => void checkForUpdate(true),
    setProgram: () => void chooseBinary().then((p) => p && relaunch()),
    openDocs: () => void shell.openExternal(DOCS_URL),
    openInBrowser: () => bridge && void shell.openExternal(bridge.url.split("#")[0] ?? bridge.origin),
    showLog: () => shell.showItemInFolder(logFile()),
    exportDiagnostics: () => void exportDiagnostics({ window: () => win, logFile }),
  })
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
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

const startOnce = (): void => {
  booting ??= boot().finally(() => {
    booting = null
  })
}

if (process.env.ROVE_DESKTOP_USER_DATA) app.setPath("userData", process.env.ROVE_DESKTOP_USER_DATA)

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on("second-instance", showWindow)
  watchFolders({ window: () => win, fromPage, show: showWindow })
  let stopSnapshots = () => {}
  app.on("child-process-gone", (_event, gone) => writeLog(`gone: ${gone.type} ${gone.reason} exit=${gone.exitCode}`))
  app.setName(APP_NAME)
  app.setAboutPanelOptions({ applicationName: APP_NAME, applicationVersion: app.getVersion() })
  app.whenReady().then(() => {
    if (!app.isPackaged) registerDisclaimSearchDir(join(app.getAppPath(), "dist", "bin"))
    openLog(logFile())
    log(`start ${app.getVersion()} (electron ${process.versions.electron}, ${process.platform}-${process.arch})`)
    if (process.platform === "darwin") log(`disclaim: ${resolveDisclaimHelper() ?? "off"}`)
    buildMenu()
    watchMenuKeys()
    watchComputers({ window: () => win, home: () => bridge?.url, fromPage, log })
    stopSnapshots = watchSnapshots({ window: () => win, fromPage, show: showWindow, log })
    app.dock?.setMenu(Menu.buildFromTemplate([commandItem("New Session", "task.new.global", {}, runCommand)]))
    startOnce()
    watchMemory(
      () => bridge?.pid,
      () => app.getAppMetrics(),
    )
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
    stopSnapshots()
    ghosttyManager.dispose()
    browserManager.dispose()
    void browserIpc?.close()
    browserIpc = null
    bridge?.stop()
  })
}
