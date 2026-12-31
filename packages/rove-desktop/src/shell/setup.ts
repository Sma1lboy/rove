import { spawn } from "node:child_process"
import { BrowserWindow } from "electron"
import { wrapSpawnWithDisclaim } from "./disclaim"
import { installCommand, installLog } from "./install-command"

const EN = {
  title: "Install Rove to get started",
  body: "Rove is not on this computer yet. Installing it takes about a minute.",
  install: "Install Rove",
  again: "Try again",
  choose: "Already installed? Choose where it is…",
  installing: "Installing Rove…",
  starting: "Rove is installed. Starting it…",
  noStart: (error: string) => `The installer could not start: ${error}`,
  notFound: "The installer finished, but Rove is not where the app looks for it.",
  offline: "Could not download the Rove installer, so nothing was installed. Check your connection, then try again.",
  stopped: (exit: string) => `The installer stopped with an error${exit}.`,
}

const ZH: typeof EN = {
  title: "安装 Rove，就可以开始了",
  body: "这台电脑上还没有 Rove。安装大约要一分钟。",
  install: "安装 Rove",
  again: "再试一次",
  choose: "已经装过了？选择它的位置…",
  installing: "正在安装 Rove…",
  starting: "Rove 装好了，正在启动…",
  noStart: (error) => `安装程序启动不了：${error}`,
  notFound: "安装程序跑完了，但在常用的位置找不到 Rove。",
  offline: "没能下载 Rove 的安装程序，所以什么都没装。请检查网络，再试一次。",
  stopped: (exit) => `安装程序出错停止了${exit}。`,
}

export const setupWords = (language: string): typeof EN => (language.startsWith("zh") ? ZH : EN)

export const setupPage = (
  words: typeof EN,
  lang: string,
): string => `<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>Rove</title>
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
  <h1>${words.title}</h1>
  <p>${words.body}</p>
  <div class="row">
    <a class="primary" id="install" href="rove-setup:install">${words.install}</a>
    <a href="rove-setup:choose">${words.choose}</a>
  </div>
  <p id="state" role="status"></p>
  <pre id="log"></pre>
<script>
  function show(s) {
    document.body.dataset.phase = s.phase
    state.textContent = s.status
    install.textContent = s.phase === "failed" ? ${JSON.stringify(words.again)} : ${JSON.stringify(words.install)}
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
  language: string
}): Setup {
  const words = setupWords(deps.language)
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
    show("done", words.starting)
    resolve(bin)
  }

  let busy = false
  const install = () => {
    if (busy) return
    busy = true
    const { run: command, shown } = installCommand()
    deps.log(`install: ${shown}`)
    const output = installLog(shown, words)
    const print = (chunk: string) => show("busy", words.installing, output.append(chunk))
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
    child.once("error", (err) => fail(words.noStart(err.message)))
    child.once("close", async (code, signal) => {
      if (!busy) return
      if (code !== 0) {
        const { status, log } = output.failure(code)
        return fail(status, signal ?? `exit ${code}`, log)
      }
      const bin = await deps.find()
      if (!bin) return fail(words.notFound, "finished, rove not found")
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
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(setupPage(words, deps.language))}`)
  return { bin: promise, close: () => win.isDestroyed() || win.destroy() }
}
