import { plainTail } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
import { terminalRows } from "@sma1lboy/rove-daemon/daemon/tasks/terminal-rows.ts"
import { describe, expect, it } from "vitest"

const ALT_SCREEN_DIALOG =
  "\x1b[38;2;153;153;153m  ⎿ \x1b[38;2;255;107;128mYou've hit your weekly limit · resets Sep 2 at 3am" +
  "\r\x1b[2B\x1b[38;2;153;153;153m✻\x1b[3GChurned for 0s · done 1:19 AM" +
  "\r\x1b[1B\x1b[3C\x1b[1mWhat do you want to do?" +
  "\r\x1b[3C\x1b[2B\x1b[22m❯\x1b[6G\x1b[38;2;153;153;153m1. \x1b[39mStop and wait for limit to reset" +
  "\r\x1b[5C\x1b[1B\x1b[38;2;153;153;153m2. \x1b[39mWait here, then continue automatically" +
  "\r\x1b[5C\x1b[1B\x1b[38;2;153;153;153m3. \x1b[39mUpgrade your plan" +
  "\r\x1b[3C\x1b[2B\x1b[3mEnter to confirm · Esc to cancel\x1b[23m\x1b[39m"

describe("terminalRows", () => {
  it("drops every kind of control sequence, private parameters and device strings included", () => {
    const codes = [
      "[>4m",
      "[>4;2m",
      "[<u",
      "[>1u",
      "[=0u",
      "[?25h",
      "[0 q",
      "[!p",
      "[31m",
      "P>|xterm 1\x1b\\",
      "_Ga=d\x1b\\",
    ]
    for (const code of codes) expect(terminalRows(`\x1b${code}hi`)).toEqual(["hi"])
  })

  it("recovers the rows of an alt-screen paint that contains no newline", () => {
    expect(ALT_SCREEN_DIALOG).not.toContain("\n")

    const rows = terminalRows(ALT_SCREEN_DIALOG).filter((line) => line.trim() !== "")

    expect(rows.length).toBeGreaterThan(1)
    expect(rows.some((l) => l.includes("What do you want to do?"))).toBe(true)
    expect(rows.some((l) => l.includes("Stop and wait for limit to reset"))).toBe(true)
    expect(rows.some((l) => l.includes("Upgrade your plan"))).toBe(true)
    expect(rows.some((l) => l.includes("hit your weekly limit"))).toBe(true)
  })

  it("keeps a line a headless engine ended with an extra carriage return", () => {
    expect(terminalRows("needs an update.\r\r\nrun claude update\r\n10%\r20%")).toEqual([
      "needs an update.",
      "run claude update",
      "20%",
    ])
  })

  it("breaks a row on absolute cursor positioning too", () => {
    expect(terminalRows("footer\x1b[44;1Hstatus")).toEqual(["footer", "status"])
  })

  it("bounds the rows one escape can synthesize", () => {
    expect(terminalRows("a\x1b[999999Bb").length).toBeLessThanOrEqual(202)
  })
})

describe("terminalRows with the terminal's width", () => {
  const COLS = 40
  const rows = (raw: string) => terminalRows(raw, { cols: COLS })
  const letters = "abcdefghij".repeat(6)

  it.each([
    ["bash", "$ echo abcdefghijabcdefghijabcdefghijabc \rdefghijabcdefghijabcdefghij\r\n"],
    [
      "zsh",
      "$ \x1b[K\x1b[?2004he\becho abcdefghijabcdefghijabcdefghijabc \r\x1b[Kd\rdefghijabcdefghijabcdefghij\x1b[?2004l\r\r\n",
    ],
  ])("keeps the first part of an input line %s wrapped", (_shell, raw) => {
    expect(rows(raw)[0]).toContain(`cho ${letters}`)
  })

  it("keeps every part of an input line that wrapped twice", () => {
    const part = "x".repeat(COLS)
    expect(rows(`$ ${"x".repeat(COLS - 2)} \r${part} \r${part}yz\r\n`)[0]).toBe(`$ ${"x".repeat(COLS * 3 - 2)}yz`)
  })

  it("counts from the prompt when a right-hand prompt moved the cursor away and back", () => {
    const typed = "x".repeat(COLS - 2)
    expect(rows(`$ \x1b[30C12:00\x1b[35D${typed} \r\x1b[Kx\rxyz`)[0]).toContain(`${typed}xyz`)
  })

  const cjk = "\u4e2d\u6587\u6298\u884c"
  const emoji = "\u{1f600}\u{1f389}\u{1f600}\u{1f389}"
  it.each([
    ["Chinese ending at the edge", `$ echo a${cjk.repeat(4)} \r${cjk}\r\n`, `$ echo a${cjk.repeat(5)}`],
    ["emoji ending at the edge", `$ echo a${emoji.repeat(4)} \r${emoji}\r\n`, `$ echo a${emoji.repeat(5)}`],
    ["Chinese one cell too wide", `$ echo ${cjk.repeat(4)} \x1b[K\u4e2d\r${cjk}\r\n`, `$ echo ${cjk.repeat(4)} ${cjk}`],
    [
      "emoji one cell too wide",
      `$ echo ${emoji.repeat(4)} \x1b[K\u{1f600}\r${emoji}\r\n`,
      `$ echo ${emoji.repeat(4)} ${emoji}`,
    ],
  ])("loses no character of a wrapped line: %s", (_name, raw, whole) => {
    expect(rows(raw)[0]).toBe(whole)
  })

  it.each([
    ["the first letter zsh draws twice", "$ e\becho hello", "$ echo hello"],
    ["bash erasing two letters", "$ echo helxx\b\x1b[K\b\x1b[Klo", "$ echo hello"],
    ["zsh erasing two letters", "$ echo helxx\b \b\b \blo", "$ echo hello"],
    ["a letter put in the middle", "$ echo heo\blo\blo\b", "$ echo hello"],
    ["a letter taken out of the middle", "$ echo heXllo\b\b\b\b\x1b[1Pllo\b\b\b", "$ echo hello"],
    ["room made for a letter", "$ echo hllo\b\b\b\x1b[1@e\b", "$ echo hello"],
    ["the cursor going left and right", "$ echo hello\b\b\b\x1b[C\x1b[1C", "$ echo hello"],
    ["a wide character replaced", "$ \u4e2d\u9519\b\b\x1b[K\u6587", "$ \u4e2d\u6587"],
    ["a wide character put in the middle", "$ \u4e2d\u5b57\b\b\u6587\u5b57\b\b", "$ \u4e2d\u6587\u5b57"],
  ])("reads an edited line as it ended up: %s", (_name, raw, end) => {
    expect(rows(`${raw}\r\r\n`)[0]).toBe(end)
  })

  it("does not grow a line past what the terminal could hold", () => {
    expect(rows(`ab\b${"\x1b[999999@".repeat(200)}\r\n`)[0]?.length).toBeLessThan(200)
  })

  it("still shows only the last state of a line the program redraws", () => {
    const bar = (n: number, width: number) => `${"#".repeat(n)}${"-".repeat(width - n - 4)} ${n}%`.padEnd(width, "-")
    for (const width of [COLS - 5, COLS, COLS + 1, COLS + 25, COLS * 2 + 1]) {
      const states = [10, 11, 12, 13].map((n) => bar(n, width))
      expect(rows(states.join("\r"))).toEqual([states.at(-1)])
    }
    expect(rows("10% \r20% \r30% ")).toEqual(["30% "])
  })
})

describe("plainTail (the death record's tail)", () => {
  it("keeps the dialog's question, not just its last painted line", () => {
    const tail = plainTail(ALT_SCREEN_DIALOG)
    expect(tail.length).toBeGreaterThan(1)
    expect(tail.join("\n")).toContain("What do you want to do?")
    expect(tail[tail.length - 1]).toContain("Enter to confirm")
  })
})

const SIGKILL_TAIL = "boot\x1b[31mRED\x1b[0m\x07back\bspace\x1b(Bcharset"

it("a picture's placeholder cells read as blanks, not as private-use characters", () => {
  const cells = "\u{10EEEE}\u0305\u0305\u{10EEEE}\u0305\u030D"
  expect(terminalRows(`\x1b[38;2;1;2;3m${cells}\x1b[39m│ caption\r\n${cells}`)).toEqual(["  │ caption", "  "])
})

describe("control bytes never reach a non-terminal consumer", () => {
  const bareControls = (text: string): string[] =>
    [...text].filter((ch) => ch.charCodeAt(0) < 0x20 && ch !== "\n" && ch !== "\t")

  it("strips bare C0 and ESC-intermediate escapes the CSI/OSC grammar misses", () => {
    expect(bareControls(SIGKILL_TAIL).length).toBeGreaterThan(0)

    expect(terminalRows(SIGKILL_TAIL)).toEqual(["bootREDbackspacecharset"])
    expect(bareControls(plainTail(SIGKILL_TAIL).join("\n"))).toEqual([])
  })
})
