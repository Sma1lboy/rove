import type { GhosttyTerminal } from "../../ghostty/terminal.ts"
import { terminalTheme } from "../../settings/prefs-theme.ts"
import { TERM_SNAPSHOT } from "../../ui/shell/shell.ts"
import { XTERM_THEME } from "../term-look.ts"

const COVER_CAP_MS = 1500
const SNAPSHOT_IDLE_MS = 800
const BASE64_CHUNK = 0x8000

interface CoverBox {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

function base64(bytes: Uint8Array): string {
  let binary = ""
  for (let at = 0; at < bytes.length; at += BASE64_CHUNK)
    binary += String.fromCharCode(...bytes.subarray(at, at + BASE64_CHUNK))
  return btoa(binary)
}

export const coverImageHtml = (src: string, box: CoverBox): string =>
  `<img alt="" src="${src}" style="position:absolute;max-width:none;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px">`

export interface GhosttyCover {
  snapshot(): string
  scheduleCapture(): void
  captureNow(): void
  raise(html: string): void
  lower(): void
  readonly raised: boolean
  dispose(): void
}

export function createGhosttyCover(gterm: GhosttyTerminal, host: HTMLElement): GhosttyCover {
  let cover: HTMLElement | null = null
  let cap: number | null = null
  let idleTimer: number | null = null
  let cachedHtml = ""
  let box: CoverBox | null = null
  let shots = 0
  let disposed = false

  const lower = () => {
    cover?.remove()
    cover = null
    if (cap !== null) window.clearTimeout(cap)
    cap = null
  }

  const captureNow = () => {
    if (idleTimer !== null) window.clearTimeout(idleTimer)
    idleTimer = null
    if (disposed) return
    const layers = [...gterm.element.querySelectorAll<HTMLCanvasElement>("canvas")].filter(
      (canvas) => canvas.style.display !== "none",
    )
    const top = layers.at(-1)
    if (!top || top.width <= 1 || top.height <= 1) return
    const rect = top.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) {
      const origin = host.getBoundingClientRect()
      box = { left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height }
    }
    const at = box
    if (!at) return
    const shot = document.createElement("canvas")
    shot.width = top.width
    shot.height = top.height
    const ctx = shot.getContext("2d")
    if (!ctx) return
    for (const layer of layers) ctx.drawImage(layer, 0, 0)
    const turn = ++shots
    shot.toBlob((blob) => {
      if (!blob) return
      void blob
        .arrayBuffer()
        .then((buf) => {
          if (!disposed && turn === shots)
            cachedHtml = coverImageHtml(`data:image/png;base64,${base64(new Uint8Array(buf))}`, at)
        })
        .catch(() => {})
    })
  }

  return {
    snapshot: () => cachedHtml,
    scheduleCapture() {
      if (idleTimer !== null) window.clearTimeout(idleTimer)
      idleTimer = window.setTimeout(captureNow, SNAPSHOT_IDLE_MS)
    },
    captureNow,
    raise(html) {
      if (!html) return
      lower()
      cover = document.createElement("div")
      cover.className = TERM_SNAPSHOT
      cover.innerHTML = html
      cover.style.backgroundColor = (terminalTheme.get() ?? XTERM_THEME).background ?? ""
      host.append(cover)
      cap = window.setTimeout(lower, COVER_CAP_MS)
    },
    lower,
    get raised() {
      return cover !== null
    },
    dispose() {
      disposed = true
      lower()
      if (idleTimer !== null) window.clearTimeout(idleTimer)
      idleTimer = null
    },
  }
}
