import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { hookCommand, isRoveHook } from "@sma1lboy/rove-core/engine/hooks/json-hooks.ts"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const ARGV = ["rove", "hook", "turn-complete", "--engine", "claude", "--hook-version", "1"]
let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "rove-hook-line-"))
  mkdirSync(join(dir, "my bin"))
  const script = '#!/bin/sh\nread line\necho "$# $line"\necho broken >&2\nexit 3\n'
  writeFileSync(join(dir, "my bin/rove"), script, { mode: 0o755 })
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const run = (shell: string, line: string, path: string) => {
  const { status, stdout, stderr } = spawnSync(shell, ["-c", line], {
    input: "payload\n",
    encoding: "utf8",
    env: { PATH: path, HOME: dir },
  })
  return { status, stdout, stderr }
}

describe.skipIf(process.platform === "win32")("a hook line when Rove is there and when it is gone", () => {
  for (const shell of ["/bin/sh", "/bin/bash", "/bin/zsh"].filter((path) => existsSync(path)))
    it(`is silent without rove, and hides nothing with it (${shell})`, () => {
      const line = hookCommand(ARGV)
      expect(run(shell, line, "/usr/bin:/bin")).toEqual({ status: 0, stdout: "", stderr: "" })
      const there = { status: 3, stdout: "6 payload\n", stderr: "broken\n" }
      expect(run(shell, line, `${join(dir, "my bin")}:/usr/bin:/bin`)).toEqual(there)
      const full = hookCommand([join(dir, "my bin/rove"), ...ARGV.slice(1)])
      expect(run(shell, full, "/usr/bin:/bin")).toEqual(there)
      expect(isRoveHook({ command: full }, ["turn-complete"])).toBe(true)
    })
})

it("Rove knows its own line, and leaves one that somebody else changed", () => {
  const line = hookCommand(ARGV, { platform: "darwin" })
  expect(isRoveHook({ command: line }, ["turn-complete"])).toBe(true)
  expect(isRoveHook({ command: `${line} && say done` }, ["turn-complete"])).toBe(false)
  expect(isRoveHook({ command: `say hi; ${line}` }, ["turn-complete"])).toBe(false)
  expect(hookCommand(ARGV, { platform: "win32" })).toBe(ARGV.join(" "))
})
