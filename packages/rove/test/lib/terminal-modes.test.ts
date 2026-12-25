import { bracketedPasteActive } from "@sma1lboy/rove-core/engine/session/paste-readiness.ts"
import {
  freshModeTrack,
  scanTerminalModes,
  terminalModePreamble,
} from "@sma1lboy/rove-daemon/daemon/tasks/terminal-modes.ts"
import { Terminal } from "@xterm/headless"
import { describe, expect, it } from "vitest"

async function xtermAfter(output: string): Promise<{ term: Terminal; replies: string }> {
  const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true })
  let replies = ""
  term.onData((data) => {
    replies += data
  })
  await new Promise<void>((resolve) => term.write(output, resolve))
  return { term, replies }
}

const PRIVATE_MODES = [
  1, 3, 6, 7, 8, 9, 12, 25, 45, 66, 67, 1000, 1002, 1003, 1004, 1005, 1006, 1015, 1016, 1047, 1048, 1049, 2004, 2026,
  5522,
]
const ANSI_MODES = [2, 4, 12, 20, 34]

const SETUPS: Record<string, string> = {
  fresh: "",
  "engine startup": "\x1b[?2004h\x1b[?1l\x1b>\x1b[?1000h\x1b[?1003h\x1b[?1006h\x1b[?2026h\x1b[?25l",
  "full-screen app": "\x1b[?1049h\x1b[?1h\x1b=\x1b[?1002;1016h\x1b[?7l\x1b[4h\x1b[?12h\x1b[?1004h",
  "mouse off again": "\x1b[?1003h\x1b[?1006h\x1b[?1000l\x1b[?1016l",
  "soft reset": "\x1b[?1h\x1b[?2004h\x1b[?1003h\x1b[?25l\x1b[!p",
  "full reset": "\x1b[?1049h\x1b[?1003h\x1b[?2004h\x1bc",
}

describe.each(Object.entries(SETUPS))("terminal mode tracking after %s", (_name, setup) => {
  it("a message sent once the startup output has scrolled out of the buffer is still pasted at once", () => {
    const track = freshModeTrack()
    scanTerminalModes(track, setup)
    expect(bracketedPasteActive(terminalModePreamble(track.modes))).toBe(track.modes.bracketedPaste)
  })

  it("answers a Kitty graphics query before the DA1 that follows it", () => {
    const track = freshModeTrack()
    const q = (keys: string) => `\x1b_G${keys};AAAA\x1b\\`
    const out = scanTerminalModes(
      track,
      `${q("i=1,s=1,v=1,a=q,t=d,f=24")}${q("i=2,a=q,t=f")}${q("i=3,a=q,q=2,t=s")}${q("i=4,a=t")}\x1b[c`,
    )
    expect(out).toEqual([
      "\x1b_Gi=1;OK\x1b\\",
      "\x1b_Gi=2;EBADF:only direct transmission is supported\x1b\\",
      "\x1b[?62;4;22;52c",
    ])
  })

  it("answers DA1 with what rove-web supports", () => {
    const track = freshModeTrack()
    scanTerminalModes(track, setup)
    expect(scanTerminalModes(track, "\x1b[c\x1b[0c").join("")).toBe("\x1b[?62;4;22;52c".repeat(2))
  })

  it("answers DECRQM exactly as xterm.js", async () => {
    const queries = [
      ...PRIVATE_MODES.map((mode) => `\x1b[?${mode}$p`),
      ...ANSI_MODES.map((mode) => `\x1b[${mode}$p`),
    ].join("")
    const track = freshModeTrack()
    const hostReplies = [...(setup + queries)].flatMap((byte) => scanTerminalModes(track, byte)).join("")
    const { replies } = await xtermAfter(setup + queries)
    expect(hostReplies).toBe(replies)
  })

  it("replays the modes of a trimmed ring", async () => {
    const track = freshModeTrack()
    scanTerminalModes(track, setup)
    const original = await xtermAfter(setup)
    const replayed = await xtermAfter(terminalModePreamble(track.modes))
    expect({ ...replayed.term.modes, synchronizedOutputMode: false }).toEqual({
      ...original.term.modes,
      synchronizedOutputMode: false,
    })
    expect(replayed.term.modes.synchronizedOutputMode).toBe(false)
    expect(replayed.term.buffer.active.type).toBe(original.term.buffer.active.type)
  })
})

describe("modes xterm.js does not know, answered as rove-web's libghostty does", () => {
  const ask = (track: ReturnType<typeof freshModeTrack>) =>
    [2027, 2031, 2048].flatMap((mode) => scanTerminalModes(track, `\x1b[?${mode}$p`)).join("")

  it("starts with grapheme clusters on, follows the program, and returns to that after RIS", () => {
    const track = freshModeTrack()
    expect(ask(track)).toBe("\x1b[?2027;1$y\x1b[?2031;2$y\x1b[?2048;2$y")
    scanTerminalModes(track, "\x1b[?2027l\x1b[?2031h\x1b[?2048h")
    expect(ask(track)).toBe("\x1b[?2027;2$y\x1b[?2031;1$y\x1b[?2048;1$y")
    expect(terminalModePreamble(track.modes)).toBe("\x1b[?2031;2048h\x1b[?2027l")
    scanTerminalModes(track, "\x1bc")
    expect(ask(track)).toBe("\x1b[?2027;1$y\x1b[?2031;2$y\x1b[?2048;2$y")
  })
})
