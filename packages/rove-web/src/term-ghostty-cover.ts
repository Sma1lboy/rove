import type { ViewportSnapshot } from "@gespenst/core/headless"
import type { GhosttyTerminal } from "./ghostty/terminal.ts"
import { terminalTheme } from "./prefs-theme.ts"
import { FONT_FAMILY, XTERM_THEME, termFontSize } from "./term-look.ts"
import { TERM_SNAPSHOT } from "./ui/shell.ts"

const COVER_CAP_MS = 1500
const SNAPSHOT_IDLE_MS = 800

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

export function renderViewportSnapshotHtml(snapshot: ViewportSnapshot): string {
  const bg = snapshot.colors.background
  const fg = snapshot.colors.foreground
  const rows = snapshot.viewportRows.map((row) => `<div>${escapeHtml(row.text || " ")}</div>`).join("")
  return `<pre style="background:rgb(${bg.r},${bg.g},${bg.b});color:rgb(${fg.r},${fg.g},${fg.b})"><div>${rows}</div></pre>`
}

export interface GhosttyCover {
  snapshot(): string
  scheduleCapture(): void
  captureNow(): void
  raise(html: string): void
  lower(): void
  readonly raised: boolean
  dispose(): void
}

export function createGhosttyCover(
  gterm: GhosttyTerminal,
  host: HTMLElement,
  getFontFamily: () => string,
): GhosttyCover {
  let cover: HTMLElement | null = null
  let cap: number | null = null
  let idleTimer: number | null = null
  let cachedHtml = ""
  let disposed = false

  const fit = () => {
    const { cols, rows } = gterm.geometry
    if (!cover || rows <= 0 || cols <= 0) return
    const h = gterm.element.clientHeight
    const w = gterm.element.clientWidth
    if (h <= 0 || w <= 0) return
    const ctx = document.createElement("canvas").getContext("2d")
    if (ctx) ctx.font = `${termFontSize()}px ${getFontFamily() || FONT_FAMILY}`
    const glyph = ctx?.measureText("W").width ?? 0
    cover.style.setProperty("--row-h", `${h / rows}px`)
    if (glyph > 0) cover.style.letterSpacing = `${w / cols - glyph}px`
  }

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
    void gterm
      .readViewport()
      .then((snap) => {
        if (!disposed) cachedHtml = renderViewportSnapshotHtml(snap)
      })
      .catch(() => {})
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
      fit()
      requestAnimationFrame(fit)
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
