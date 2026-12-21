import { msysDescendantWinpids, msysPsFor, parseMsysPs } from "@sma1lboy/rove-daemon/daemon/infra/process-tree.ts"
import { describe, expect, test } from "vitest"

const PS = [
  "      PID    PPID    PGID     WINPID   TTY         UID    STIME COMMAND",
  "    44524       1   44524      59448  cons10    197612 22:25:54 /usr/bin/bash",
  "    44600   44524   44524      61476  cons10    197612 22:26:44 /usr/bin/bash",
  "I   44794   44600   44794      48024  cons10    197612 22:26:44 /c/Users/me/AppData/Roaming/npm/claude",
  "    44900   44794   44794      50000  cons10    197612 22:27:00 /usr/bin/git",
  "    18710       1   18710      37576  cons12    197612 21:12:43 /usr/bin/bash",
  "    18800   18710   18800      37600  cons12    197612 21:12:44 /usr/bin/vim",
].join("\r\n")

describe("parseMsysPs", () => {
  test("reads pid, ppid and Windows pid, with or without a status flag", () => {
    const rows = parseMsysPs(PS)
    expect(rows).toHaveLength(6)
    expect(rows[2]).toEqual({ pid: 44794, ppid: 44600, winpid: 48024 })
  })
})

describe("msysDescendantWinpids", () => {
  test("follows MSYS parentage from the shell down to the exec'd engine and its children", () => {
    expect(msysDescendantWinpids(parseMsysPs(PS), 59448).sort()).toEqual([48024, 50000, 61476])
  })

  test("a root MSYS does not know (a native shell) adds nothing — taskkill /T is complete there", () => {
    expect(msysDescendantWinpids(parseMsysPs(PS), 12345)).toEqual([])
  })

  test("a self-parented row cannot loop the walk", () => {
    const rows = [
      { pid: 1, ppid: 1, winpid: 10 },
      { pid: 2, ppid: 1, winpid: 20 },
    ]
    expect(msysDescendantWinpids(rows, 10)).toEqual([20])
  })
})

describe("msysPsFor", () => {
  test("only a bash shell has an MSYS table to read", () => {
    expect(msysPsFor(undefined)).toBeNull()
    expect(msysPsFor("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe")).toBeNull()
  })
})
