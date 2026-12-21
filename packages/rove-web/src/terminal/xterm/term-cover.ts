import type { SerializeAddon } from "@xterm/addon-serialize"
import type { IDisposable, Terminal } from "@xterm/xterm"
import { terminalTheme } from "../../settings/prefs-theme.ts"
import { TERM_SNAPSHOT } from "../../ui/shell/shell.ts"
import { FONT_FAMILY, XTERM_THEME } from "../term-look.ts"

const COVER_CAP_MS = 1500

export interface TermCover {
  snapshot(): string
  raise(html: string): void
  lower(): void
  readonly raised: boolean
}

export function createCover(term: Terminal, host: HTMLElement, serialize: SerializeAddon): TermCover {
  let cover: HTMLElement | null = null
  let resize: IDisposable | null = null
  let cap: number | null = null
  const fit = () => {
    const screen = term.element?.querySelector<HTMLElement>(".xterm-screen")
    if (!cover || !screen || term.rows <= 0 || term.cols <= 0) return
    const ctx = document.createElement("canvas").getContext("2d")
    if (ctx) ctx.font = `${term.options.fontSize ?? 15}px ${term.options.fontFamily ?? FONT_FAMILY}`
    const glyph = ctx?.measureText("W").width ?? 0
    cover.style.setProperty("--row-h", `${screen.clientHeight / term.rows}px`)
    if (glyph > 0) cover.style.letterSpacing = `${screen.clientWidth / term.cols - glyph}px`
  }
  const lower = () => {
    cover?.remove()
    cover = null
    resize?.dispose()
    resize = null
    if (cap !== null) window.clearTimeout(cap)
    cap = null
  }
  return {
    snapshot: () => serialize.serializeAsHTML({ scrollback: 0, includeGlobalBackground: true }),
    raise(html) {
      lower()
      cover = document.createElement("div")
      cover.className = TERM_SNAPSHOT
      cover.innerHTML = html
      cover.style.backgroundColor = (terminalTheme.get() ?? XTERM_THEME).background ?? ""
      host.append(cover)
      fit()
      requestAnimationFrame(fit)
      resize = term.onResize(fit)
      cap = window.setTimeout(lower, COVER_CAP_MS)
    },
    lower,
    get raised() {
      return cover !== null
    },
  }
}
