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

describe("plainTail (the death record's tail)", () => {
  it("keeps the dialog's question, not just its last painted line", () => {
    const tail = plainTail(ALT_SCREEN_DIALOG)
    expect(tail.length).toBeGreaterThan(1)
    expect(tail.join("\n")).toContain("What do you want to do?")
    expect(tail[tail.length - 1]).toContain("Enter to confirm")
  })
})

const SIGKILL_TAIL = "boot\x1b[31mRED\x1b[0m\x07back\bspace\x1b(Bcharset"

describe("control bytes never reach a non-terminal consumer", () => {
  const bareControls = (text: string): string[] =>
    [...text].filter((ch) => ch.charCodeAt(0) < 0x20 && ch !== "\n" && ch !== "\t")

  it("strips bare C0 and ESC-intermediate escapes the CSI/OSC grammar misses", () => {
    expect(bareControls(SIGKILL_TAIL).length).toBeGreaterThan(0)

    expect(terminalRows(SIGKILL_TAIL)).toEqual(["bootREDbackspacecharset"])
    expect(bareControls(plainTail(SIGKILL_TAIL).join("\n"))).toEqual([])
  })
})
