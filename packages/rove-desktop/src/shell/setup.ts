import { spawn } from "node:child_process"
import { BrowserWindow } from "electron"
import { wrapSpawnWithDisclaim } from "./disclaim"
import { installCommand, installLog } from "./install-command"

const PAGE = `<!doctype html><meta charset="utf-8"><title>Rove</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 44px 32px 24px; background: #141413; color: #ece9e1; -webkit-user-select: none;
    font: 14px/1.5 -apple-system, "Segoe UI", system-ui, sans-serif; display: flex; flex-direction: column; gap: 12px;
    height: 100vh; box-sizing: border-box; -webkit-app-region: drag; }
  h1 { margin: 0; font-size: 20px; font-weight: 600; }
  p { margin: 0; color: #a8a499; }
  .row { display: flex; align-items: center; gap: 16px; margin-top: 4px; -webkit-app-region: no-drag; }
  a { color: #a8a499; font-size: 13px; }
  a.primary { background: #cc785c; color: #141413; font-weight: 600; text-decoration: none; border-radius: 4px;
    padding: 7px 16px; }
  body[data-phase=busy] .row, body[data-phase=done] .row { opacity: .5; pointer-events: none; }
  #state { min-height: 21px; max-height: 63px; overflow-wrap: anywhere; overflow-y: auto; }
  #state, pre { -webkit-user-select: text; -webkit-app-region: no-drag; }
  body[data-phase=failed] #state { color: #e0715f; }
  pre { flex: 1; min-height: 0; margin: 0; padding: 10px 12px; overflow: auto; border-radius: 4px; background: #1d1c1a;
    color: #a8a499; font: 11px/16px ui-monospace, Menlo, Consolas, monospace; white-space: pre-wrap;
    overflow-wrap: anywhere; }
  pre:empty { visibility: hidden; }
</style>
<body data-phase="idle">
  <h1>Install Rove to get started</h1>
  <p>This app is a window on the Rove command-line program, and this computer does not have it yet.
    Installing takes about a minute and also sets up Bun, the runtime Rove uses.</p>
  <div class="row">
    <a class="primary" id="install" href="rove-setup:install">Install Rove</a>
    <a href="rove-setup:choose">I already have it: choose the rove program…</a>
  </div>
  <p id="state" role="status"></p>
  <pre id="log"></pre>
<script>
  function show(s) {
    document.body.dataset.phase = s.phase
    state.textContent = s.status
    install.textContent = s.phase === "failed" ? "Try again" : "Install Rove"
    if (s.log !== undefined) { log.textContent = s.log; log.scrollTop = log.scrollHeight }
  }
</script>`

export interface Setup {
  readonly bin: Promise<string | null>
  close(): void
}

export function openSetup(deps: {
  find: () => Promise<string | null> | string | null
  choose: () => Promise<string | null>
  log: (message: string) => void
}): Setup {
  const { promise, resolve } = Promise.withResolvers<string | null>()
  const win = new BrowserWindow({
    width: 620,
    height: 480,
    resizable: false,
    title: "Rove",
    backgroundColor: "#141413",
    ...(process.platform === "darwin" ? { titleBarStyle: "hiddenInset" as const } : {}),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  })
  if (process.platform === "linux") win.setMenuBarVisibility(false)
  win.on("closed", () => resolve(null))

  const show = (phase: "idle" | "busy" | "failed" | "done", status: string, log?: string) => {
    if (win.isDestroyed()) return
    void win.webContents.executeJavaScript(`show(${JSON.stringify({ phase, status, log })})`).catch(() => {})
  }
  const found = (bin: string) => {
    show("done", "Rove is installed. Starting it…")
    resolve(bin)
  }

  let busy = false
  const install = () => {
    if (busy) return
    busy = true
    const { run: command, shown } = installCommand()
    deps.log(`install: ${shown}`)
    const output = installLog(shown)
    const print = (chunk: string) => show("busy", "Installing Rove…", output.append(chunk))
    print("")
    const child =
      process.platform === "win32"
        ? spawn(command, { shell: true, stdio: ["ignore", "pipe", "pipe"] })
        : (() => {
            const wrapped = wrapSpawnWithDisclaim("/bin/sh", ["-c", command])
            return spawn(wrapped.command, wrapped.args, { stdio: ["ignore", "pipe", "pipe"] })
          })()
    child.stdout.setEncoding("utf8").on("data", print)
    child.stderr.setEncoding("utf8").on("data", print)
    const fail = (status: string, diagnostic = status, log?: string) => {
      busy = false
      deps.log(`install: ${diagnostic}`)
      show("failed", status, log)
    }
    child.once("error", (err) => fail(`The installer could not start: ${err.message}`))
    child.once("close", async (code, signal) => {
      if (!busy) return
      if (code !== 0) {
        const { status, log } = output.failure(code)
        return fail(status, signal ?? `exit ${code}`, log)
      }
      const bin = await deps.find()
      if (!bin)
        return fail(
          "The installer finished, but the rove program is still not where the app looks for it.",
          "finished, rove not found",
        )
      deps.log(`install: found ${bin}`)
      found(bin)
    })
  }

  win.webContents.on("will-navigate", (event, url) => {
    event.preventDefault()
    if (url === "rove-setup:install") install()
    if (url === "rove-setup:choose") void deps.choose().then((bin) => bin && found(bin))
  })
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`)
  return { bin: promise, close: () => win.isDestroyed() || win.destroy() }
}
