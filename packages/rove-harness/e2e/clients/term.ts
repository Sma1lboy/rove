import xterm from "@xterm/headless"
import { BIN, ROOT, env, note, sleep, until } from "./lib.ts"

export async function tui(cols = 150, rows = 44) {
  const screen = new xterm.Terminal({ cols, rows, allowProposedApi: true })
  const p = Bun.spawn([BIN], {
    cwd: ROOT,
    env: { ...env, TERM: "xterm-256color", COLORTERM: "truecolor", EDITOR: "vi", VISUAL: "vi" },
    terminal: { cols, rows, data: (_t, d) => screen.write(d) },
  })
  note(p.pid)
  screen.onData((d) => p.exitCode === null && p.terminal?.write(d))
  const text = () => Array.from({ length: rows }, (_, i) => screen.buffer.active.getLine(screen.buffer.active.baseY + i)?.translateToString(true) ?? "").join("\n")
  return {
    p,
    text,
    async keys(...all: string[]) {
      for (const k of all) {
        p.terminal?.write(k)
        await sleep(350)
      }
    },
    shows: (what: string | RegExp, ms = 25_000) => until(() => (typeof what === "string" ? text().includes(what) : what.test(text())), ms),
  }
}
