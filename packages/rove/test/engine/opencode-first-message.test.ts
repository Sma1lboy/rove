import { OPENCODE } from "@sma1lboy/rove-core/engine/screen/contrib-screen-manifests.ts"
import { classifyScreen } from "@sma1lboy/rove-core/engine/screen/screen-state.ts"
import { pastePromptWhenEngineUp } from "@sma1lboy/rove-core/engine/session/hosted-session-readiness.ts"
import type { HostedSessionRpc } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { describe, expect, it, vi } from "vitest"

const dialog =
  "Update Available\r\nA new release v1.19.5 is available.\r\nWould you like to update now?\r\nAsk / Skip / Confirm\r\nenter send"

describe("OpenCode first message behind the update dialog", () => {
  it("recognizes the dialog above an idle footer, but not an update notification", () => {
    expect(classifyScreen(OPENCODE, dialog)).toBe("blocked")
    expect(classifyScreen(OPENCODE, "Update Available\nRun 'opencode upgrade' to update manually.\nenter send")).toBe(
      "idle",
    )
  })

  it.each(["dismiss", "timeout", "exit"] as const)("holds the paste until %s", async (ending) => {
    let cleared = false
    let written = ""
    const writes: string[] = []
    const request = vi.fn(async (name: string, payload?: unknown) => {
      if (name === "pty.list") return { sessions: [{ key: "task::tab-1", alive: true, pid: 42 }] }
      if (name === "pty.peek")
        return {
          alive: !(cleared && ending === "exit"),
          exists: true,
          pid: 42,
          offset: 1,
          cols: 100,
          rows: 30,
          sinceValid: false,
          data: Buffer.from(
            `\x1b[?2004h\x1b[25;1H${dialog}${cleared && ending === "dismiss" ? "\x1b[2J\x1b[Henter send" : ""}${written}`,
          ).toString("base64"),
        }
      if (name === "pty.write") {
        expect(cleared).toBe(true)
        const data = (payload as { data: string }).data
        writes.push(data)
        written += data
        return {}
      }
      throw new Error(`unexpected ${name}`)
    })
    const sending = pastePromptWhenEngineUp(
      { request: request as HostedSessionRpc["request"] },
      "task::tab-1",
      "opencode",
      "fix it",
      {
        snapshot: async () => "42 1 /bin/zsh\n43 42 opencode\n",
        timeoutMs: ending === "timeout" ? 100 : 60_000,
        intervalMs: 1,
        sleep: async () => {
          cleared = true
          await new Promise((resolve) => setTimeout(resolve, 1))
        },
      },
    )
    if (ending === "timeout") {
      await expect(sending).rejects.toMatchObject({ code: "AWAITING_PERMISSION" })
      expect(writes).toEqual([])
      return
    }
    const outcome = await sending
    if (ending === "dismiss") {
      expect(outcome?.confirmed).toBe(true)
      expect(writes).toEqual(["\x1b[200~fix it\x1b[201~", "\r"])
    } else {
      expect(outcome).toBeNull()
      expect(writes).toEqual([])
    }
  })

  it("waits out opencode 2.x's blank boot screen, which already enables bracketed paste", async () => {
    let peeks = 0
    const writes: string[] = []
    const request = vi.fn(async (name: string, payload?: unknown) => {
      if (name === "pty.list") return { sessions: [{ key: "task::tab-1", alive: true, pid: 42 }] }
      if (name === "pty.peek") {
        peeks++
        const screen = peeks > 10 ? '\x1b[20;1H  Ask anything… "What is the tech stack?"\r\n  Build · Big Pickle' : ""
        return {
          alive: true,
          exists: true,
          pid: 42,
          offset: 1,
          cols: 100,
          rows: 30,
          sinceValid: false,
          data: Buffer.from(`\x1b[?2004h${screen}${writes.join("")}`).toString("base64"),
        }
      }
      if (name === "pty.write") {
        expect(peeks).toBeGreaterThan(10)
        writes.push((payload as { data: string }).data)
        return {}
      }
      throw new Error(`unexpected ${name}`)
    })
    const outcome = await pastePromptWhenEngineUp(
      { request: request as HostedSessionRpc["request"] },
      "task::tab-1",
      "opencode",
      "fix it",
      {
        snapshot: async () => "42 1 /bin/zsh\n43 42 opencode\n",
        timeoutMs: 5_000,
        intervalMs: 1,
        sleep: () => new Promise((resolve) => setTimeout(resolve, 1)),
      },
    )
    expect(outcome?.confirmed).toBe(true)
    expect(writes).toEqual(["\x1b[200~fix it\x1b[201~", "\r"])
  })
})
