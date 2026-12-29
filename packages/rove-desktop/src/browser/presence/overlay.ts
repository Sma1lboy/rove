import { WebContentsView } from "electron"
import type { BrowserBounds } from "../browser-protocol"

export interface Overlay {
  readonly view: WebContentsView
  readonly ready: () => boolean
  run(script: string): Promise<unknown>
  place(bounds: BrowserBounds): void
  show(on: boolean): void
  zoom(factor: number): void
  capture(): Promise<Buffer>
  close(): void
}

export type OverlayFactory = (url: string, onLink: (name: string) => void) => Overlay

const LINK = /^rove-presence:([a-z]+)$/

export const createOverlay: OverlayFactory = (url, onLink) => {
  const view = new WebContentsView({
    webPreferences: {
      partition: "rove-presence",
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  })
  const wc = view.webContents
  let loaded = false
  let visible = false
  let bounds: BrowserBounds | undefined
  view.setBackgroundColor("#00000000")
  view.setVisible(false)
  wc.setWindowOpenHandler(() => ({ action: "deny" }))
  wc.on("will-navigate", (event, to) => {
    event.preventDefault()
    const name = LINK.exec(to)?.[1]
    if (name) onLink(name)
  })
  const load = wc.loadURL(url).then(
    () => {
      loaded = true
    },
    () => {},
  )
  return {
    view,
    ready: () => loaded && !wc.isDestroyed(),
    run: (script) =>
      load.then(() => (wc.isDestroyed() ? undefined : wc.executeJavaScript(script))).catch(() => undefined),
    place(next) {
      if (
        bounds &&
        bounds.x === next.x &&
        bounds.y === next.y &&
        bounds.width === next.width &&
        bounds.height === next.height
      )
        return
      bounds = next
      view.setBounds(next)
    },
    show(on) {
      if (visible === on) return
      visible = on
      view.setVisible(on)
    },
    zoom(factor) {
      if (!wc.isDestroyed() && wc.getZoomFactor() !== factor) wc.setZoomFactor(factor)
    },
    capture: async () => (await wc.capturePage()).toPNG(),
    close() {
      if (!wc.isDestroyed()) wc.close({ waitForBeforeUnload: false })
    },
  }
}
