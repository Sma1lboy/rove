import {
  deliverToHostedKey,
  pastePromptWhenEngineUp,
  writeHostedPrompt,
} from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import type { HostedSessionRpc } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { describe, expect, it } from "vitest"

const KEY = "task::tab-1"
const RULE = "─".repeat(80)
const CLAUDE_BOX = ["⏺ Done.", "", RULE, "❯ ", RULE, "  ⏵⏵ auto mode on (shift+tab to cycle)"]

describe("a message is not typed into the shell an engine leaves when it exits", () => {
  const SHELL = ["Resume this session with:", "claude --resume 1234", "", "user@mac repo % "]

  function leaving(
    frames: { before: readonly string[]; after: readonly string[] },
    gone: (writes: readonly string[], since: number) => boolean,
  ) {
    const began = Date.now()
    const writes: string[] = []
    const left = () => gone(writes, Date.now() - began)
    const request = async (name: string, payload?: unknown) => {
      if (name === "pty.list") return { sessions: [{ key: KEY, alive: true, pid: 42 }] }
      if (name === "pty.write") {
        writes.push((payload as { data: string }).data)
        return {}
      }
      const screen = `\x1b[?2004h${(left() ? frames.after : frames.before).join("\r\n")}`
      return { alive: true, offset: 1, cols: 80, rows: 24, data: Buffer.from(screen).toString("base64") }
    }
    const snapshot = async () => `42 1 /bin/zsh\n${left() ? "" : "43 42 claude\n"}`
    return { rpc: { request: request as HostedSessionRpc["request"] }, writes, snapshot }
  }
  const GONE = { code: "ENGINE_NOT_RUNNING" }

  it("an engine that exits while its input box is waited for gets nothing: the shell it leaves would run the message", async () => {
    const { rpc, writes, snapshot } = leaving({ before: ["  Working…"], after: SHELL }, (_w, ms) => ms > 600)
    const opts = { vendor: "claude", engineBin: "claude", snapshot }
    await expect(deliverToHostedKey(rpc, KEY, "rm notes", opts)).rejects.toMatchObject(GONE)
    expect(writes).toEqual([])
  })

  it("the web composer, which cannot name the engine's command, is held back the same way", async () => {
    const { rpc, writes, snapshot } = leaving({ before: ["  Working…"], after: SHELL }, (_w, ms) => ms > 600)
    const sent = writeHostedPrompt(rpc, KEY, "rm notes", { ready: true, vendor: "claude", snapshot })
    await expect(sent).rejects.toMatchObject(GONE)
    expect(writes).toEqual([])
  })

  it.each([
    ["codex", ["› fix the login page", "", "• Done.", "", "user@mac repo % "]],
    ["opencode", ["Session ended", "user@mac repo % "]],
  ])(
    "%s that exited before the message was sent gets nothing, even when no command is named",
    async (vendor, screen) => {
      const { rpc, writes, snapshot } = leaving({ before: screen, after: screen }, () => true)
      await expect(writeHostedPrompt(rpc, KEY, "rm notes", { ready: true, vendor, snapshot })).rejects.toMatchObject(
        GONE,
      )
      expect(writes).toEqual([])
    },
  )

  it("a refusal says how to get the message through, for an engine that ended or one Rove cannot recognize", async () => {
    const { rpc, writes } = leaving({ before: CLAUDE_BOX, after: CLAUDE_BOX }, () => false)
    const snapshot = async () => "42 1 /bin/zsh\n43 42 helper --model x\n"
    const sent = writeHostedPrompt(rpc, KEY, "hi", { ready: true, vendor: "claude", engineBin: "my-wrapper", snapshot })
    await expect(sent).rejects.toMatchObject({
      ...GONE,
      message: expect.stringMatching(/start the session again.*launch command.*own name/s),
    })
    expect(writes).toEqual([])
  })

  it("a wrapper of an engine Rove was not told about is still held at that engine's menu", async () => {
    const menu = ["Do you trust this folder?", "", "❯ 1. No, exit", "  2. Yes", "", "Enter to confirm"]
    const { rpc, writes, snapshot } = leaving({ before: menu, after: menu }, () => false)
    const sent = writeHostedPrompt(rpc, KEY, "hi", {
      ready: true,
      vendor: "generic",
      engineBin: "my-wrapper",
      snapshot,
    })
    await expect(sent).rejects.toMatchObject({ code: "AWAITING_PERMISSION" })
    expect(writes).toEqual([])
  })

  it("an input box the engine left on screen does not count once its process is gone", async () => {
    const { rpc, writes, snapshot } = leaving({ before: CLAUDE_BOX, after: CLAUDE_BOX }, () => true)
    const opts = { vendor: "claude", engineBin: "claude", snapshot }
    await expect(deliverToHostedKey(rpc, KEY, "rm notes", opts)).rejects.toMatchObject(GONE)
    expect(writes).toEqual([])
  })

  it("a first message meets the same check when the engine exits after its input box showed", async () => {
    let looks = 0
    const { rpc, writes, snapshot } = leaving({ before: CLAUDE_BOX, after: SHELL }, () => looks > 3)
    const request = async (name: string, payload?: unknown) => {
      if (name === "pty.peek") looks += 1
      return rpc.request(name, payload)
    }
    const counted = { request: request as HostedSessionRpc["request"] }
    expect(await pastePromptWhenEngineUp(counted, KEY, "claude", "rm notes", { snapshot })).toBeNull()
    expect(looks).toBeGreaterThan(3)
    expect(writes).toEqual([])
  })

  it("an engine that exits between the text and Enter does not get Enter", async () => {
    const { rpc, writes, snapshot } = leaving({ before: CLAUDE_BOX, after: SHELL }, (w) => w.length > 0)
    const opts = { vendor: "claude", engineBin: "claude", snapshot }
    await expect(deliverToHostedKey(rpc, KEY, "rm notes", opts)).rejects.toMatchObject(GONE)
    expect(writes).toHaveLength(1)
    expect(writes[0]).not.toMatch(/\r$/)
  })

  it.each([
    ["shows the engine's input box", CLAUDE_BOX, 2],
    ["does not look like the engine's", SHELL, 0],
  ])(
    "when the process list cannot be read, a screen that %s decides",
    async (_name, screen, written) => {
      const { rpc, writes } = leaving({ before: screen, after: screen }, () => false)
      const snapshot = async () => {
        throw new Error("ps timed out")
      }
      const sent = deliverToHostedKey(rpc, KEY, "keep going", { vendor: "claude", engineBin: "claude", snapshot })
      if (written) await sent
      else await expect(sent).rejects.toMatchObject({ code: "ENGINE_PROBE_FAILED" })
      expect(writes).toHaveLength(written)
    },
    15_000,
  )
})
