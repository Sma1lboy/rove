import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")

const CHILD = `
import { mock } from "bun:test"
import * as real from "node:fs"
const [file, marker, delayRaw] = process.argv.slice(1)
const delay = Number(delayRaw)
const read = real.readFileSync
if (delay > 0) {
  mock.module("node:fs", () => ({
    ...real,
    readFileSync: (...args) => {
      const value = read(...args)
      if (String(args[0]) === file) {
        process.stdout.write("reading\\n")
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay)
      }
      return value
    },
  }))
}
const { recordInbound } = await import("@sma1lboy/rove-core/connectors/inbound-log.ts")
recordInbound(marker, { connector: "weixin", owner: false, sender: marker, text: marker }, file)
`

function startChild(file: string, marker: string, delayMs: number, onReading?: () => void): Promise<void> {
  const { promise, resolve: done, reject } = Promise.withResolvers<void>()
  const child = spawn("bun", ["-e", CHILD, file, marker, String(delayMs)], {
    cwd: PACKAGE_ROOT,
    stdio: ["ignore", "pipe", "pipe"],
  })
  let stderr = ""
  let stdout = ""
  child.stdout.on("data", (chunk) => {
    stdout += String(chunk)
    if (stdout.includes("reading")) {
      stdout = ""
      onReading?.()
    }
  })
  child.stderr.on("data", (chunk) => {
    stderr += String(chunk)
  })
  child.on("error", reject)
  child.on("exit", (code) =>
    code === 0 ? done() : reject(new Error(`inbound child exited ${code}: ${stderr.slice(-600)}`)),
  )
  return promise
}

describe("the inbound log under two recorders", () => {
  it("keeping a trimmed log does not drop a line another process just added", async () => {
    const dir = mkdtempSync(join(tmpdir(), "inbound-trim-race-"))
    const file = join(dir, "inbound.jsonl")
    const filler = Array.from(
      { length: 4000 },
      (_, i) => `${JSON.stringify({ prompt: `old ${i}`, via: { connector: "weixin", owner: true, text: "old" } })}`,
    )
    writeFileSync(file, `${filler.join("\n")}\n`, { mode: 0o600 })

    let second: Promise<void> = Promise.resolve()
    const first = startChild(file, "first-sender", 300, () => {
      second = startChild(file, "second-sender", 0)
    })
    await first
    await second

    const entries = readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { prompt: string; via: { sender?: string } })
    const senders = Object.fromEntries(entries.map((row) => [row.prompt, row.via.sender]))
    expect(senders).toMatchObject({ "first-sender": "first-sender", "second-sender": "second-sender" })
  })
})
