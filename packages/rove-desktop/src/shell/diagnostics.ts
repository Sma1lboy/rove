import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type BrowserWindow, app, dialog, shell } from "electron"
import { redact } from "./bridge"
import { gpuFootprintSummary } from "./memory-log"

export interface DiagnosticsDeps {
  readonly window: () => BrowserWindow | null
  readonly logFile: () => string
}

function readText(path: string): string {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return ""
  }
}

export async function exportDiagnostics(deps: DiagnosticsDeps): Promise<void> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const picked = await dialog.showSaveDialog({
    defaultPath: join(app.getPath("downloads"), `rove-diagnostics-${stamp}.txt`),
  })
  if (picked.canceled || !picked.filePath) return
  const win = deps.window()
  const page: unknown = await win?.webContents
    .executeJavaScript(`JSON.parse(localStorage.getItem("rove.crashLog") ?? "[]").join("\\n")`)
    .catch(() => "")
  const renderer: unknown = await win?.webContents
    .executeJavaScript(
      `JSON.stringify({
        terminals: document.querySelectorAll(".xterm").length,
        xtermCanvases: document.querySelectorAll(".xterm canvas").length,
        canvases: document.querySelectorAll("canvas").length,
        dpr: window.devicePixelRatio,
        visibility: document.visibilityState,
      })`,
    )
    .catch(() => "")
  const metrics = app.getAppMetrics()
  const processLines = metrics.map((m) => {
    const ws = Math.round(m.memory.workingSetSize / 1024)
    const priv = m.memory.privateBytes ? Math.round(m.memory.privateBytes / 1024) : 0
    return `${m.type.toLowerCase()}(${m.pid}) ws=${ws}MB priv=${priv}MB cpu=${m.cpu.percentCPUUsage.toFixed(1)}%`
  })
  const gpuMetric = metrics.find((m) => m.type === "GPU")
  const gpuFootprint = gpuMetric ? await gpuFootprintSummary(gpuMetric.pid) : null
  const v = process.versions
  const zoom = win ? win.webContents.getZoomLevel().toFixed(2) : "n/a"
  const logPath = deps.logFile()
  const parts = [
    `Rove Desktop ${app.getVersion()} electron ${v.electron} chrome ${v.chrome} ${process.platform}-${process.arch} ${process.getSystemVersion()} zoom=${zoom}`,
    `gpu: ${JSON.stringify(app.getGPUFeatureStatus())}`,
    `== processes ==\n${processLines.join("\n")}`,
    ...(gpuFootprint ? [`== gpu-footprint ==\n${gpuFootprint}`] : []),
    `== renderer ==\n${typeof renderer === "string" ? renderer : ""}`,
    `== page ==\n${redact(typeof page === "string" ? page : "")}`,
    `== desktop.log ==\n${readText(`${logPath}.1`)}${readText(logPath)}`,
  ]
  writeFileSync(picked.filePath, `${parts.join("\n\n")}\n`, "utf8")
  shell.showItemInFolder(picked.filePath)
}
