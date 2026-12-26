import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  type HostedSessionRpc,
  writeHostedPrompt,
  writeHostedPromptIfLive,
} from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { INPUT_SCREEN } from "./input-screen.ts"

let home: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-omp-paste-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

const KEY = "task::tab-1"
const OMP_OPTS = { vendor: "omp" as const, engineBin: "omp", snapshot: async () => "123 1 -zsh\n456 123 omp\n" }

function makeLines(count: number, marker: string): string {
  const lines = Array.from(
    { length: count },
    (_, i) => `line ${i + 1} of ${marker} with enough filler text to look like a real long message.`,
  )
  lines[0] = `HEAD-${marker}`
  lines[count - 1] = `TAIL-${marker}`
  return lines.join("\n")
}

function ompRpc() {
  let output = `${INPUT_SCREEN}\r\n· ready · omp ·\r\n`
  let menu = false
  let pending = ""
  let composer = ""
  const written: string[] = []
  const submitted: string[] = []
  const request = vi.fn(async (name: string, payload?: { key?: string; data?: string; sinceOffset?: number }) => {
    if (name === "pty.list") return { sessions: [{ key: KEY, alive: true, pid: 123, command: ["omp"], title: "" }] }
    if (name === "pty.peek") {
      const bytes = Buffer.from(output, "utf8")
      const from = payload?.sinceOffset
      return {
        exists: true,
        alive: true,
        pid: 123,
        offset: bytes.length,
        sinceValid: from !== undefined,
        data: bytes.subarray(from ?? 0).toString("base64"),
      }
    }
    if (name === "pty.write") {
      const data = payload?.data ?? ""
      written.push(data)
      if (data.startsWith("\x1b[200~") && data.endsWith("\x1b[201~")) {
        const text = data.slice(6, -6)
        const lines = text.replace(/\r\n?/g, "\n").split("\n").length
        if (lines >= 100) {
          menu = true
          pending = text
          output += `\r\nPasted ${lines} lines\r\n`
        } else if (lines > 10 || text.length > 1000) {
          composer = text
          output += "\r\n[chip]\r\n"
        } else {
          composer = text
          output += `\r\n${text}\r\n`
        }
      } else if (data === "\r") {
        if (menu) {
          menu = false
          composer = pending
          pending = ""
          output += "\r\n[selected]\r\n"
        } else {
          submitted.push(composer)
          output += `\r\n${composer}\r\n`
          composer = ""
        }
      }
      return { written: true }
    }
    return {}
  })
  return {
    rpc: { request } as unknown as HostedSessionRpc,
    written,
    submitted,
  }
}

test("omp pastes of 100+ lines are handed over as a file reference and submit once", async () => {
  const prompt = makeLines(100, "LONG")
  const { rpc, written, submitted } = ompRpc()

  const outcome = await writeHostedPromptIfLive(rpc, KEY, prompt, OMP_OPTS)

  expect(outcome).toMatchObject({ ready: true, confirmed: true })
  expect(written).toHaveLength(2)
  expect(written[1]).toBe("\r")
  expect(submitted).toHaveLength(1)
  const reference = submitted[0]!
  expect(reference).toContain("The message is too long to paste into the input box.")
  const path = reference.split("\n")[1]!
  expect(path).toMatch(/\.rove\/attachments\/paste-[^/]+\.md$/)
  expect(readFileSync(path, "utf8")).toBe(prompt)
  expect(reference.length).toBeLessThan(1000)
  expect(reference.replace(/\r\n?/g, "\n").split("\n").length).toBeLessThanOrEqual(10)
})

test("omp pastes under 100 lines stay inline", async () => {
  const prompt = makeLines(99, "SHORT")
  const { rpc, written } = ompRpc()

  const sent = await writeHostedPrompt(rpc, KEY, prompt, { ...OMP_OPTS, ready: true })

  expect(sent?.sent).toBe(prompt)
  expect(written[0]).toBe(`\x1b[200~${prompt}\x1b[201~`)
  expect(written[1]).toBe("\r")
})
