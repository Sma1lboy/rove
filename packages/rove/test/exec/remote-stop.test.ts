import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RemoteExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const FAKE_SSH = `#!/bin/sh
for last; do :; done
case "$last" in check|-fN) exit 0;; esac
sh -c "$last"
exit $?
`

let base: string
let host: RemoteExecHost
const started: number[] = []

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function pidsIn(file: string, count: number): Promise<number[]> {
  await vi.waitFor(() => {
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, "utf8").trim().split("\n")).toHaveLength(count)
  })
  const pids = readFileSync(file, "utf8").trim().split("\n").map(Number)
  started.push(...pids)
  return pids
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "rove-remote-stop-"))
  const ssh = join(base, "ssh")
  writeFileSync(ssh, FAKE_SSH)
  chmodSync(ssh, 0o755)
  vi.stubEnv("PATH", `${base}:${process.env.PATH}`)
  host = new RemoteExecHost({
    host: "box.example.com",
    user: "dev",
    auth: { kind: "key" },
    controlPath: join(base, "box.sock"),
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  for (const pid of started.splice(0)) if (alive(pid)) process.kill(pid, "SIGKILL")
})

describe("a cancelled remote command", () => {
  it("ends on the other computer, with its children", async () => {
    const pids = join(base, "pids")
    const stop = new AbortController()
    const running = host.run(["sh", "-c", 'sleep 300 & echo $$ >> "$1"; echo $! >> "$1"; wait', "sh", pids], {
      signal: stop.signal,
    })
    const there = await pidsIn(pids, 2)
    expect(there.every(alive)).toBe(true)

    stop.abort()
    await running
    await vi.waitFor(() => expect(there.filter(alive)).toEqual([]), { timeout: 10_000 })
  }, 20_000)

  it("ends even when a child ignores the polite request", async () => {
    const pids = join(base, "pids")
    const stop = new AbortController()
    const running = host.run(["sh", "-c", `trap "" TERM; echo $$ >> "$1"; while :; do sleep 1; done`, "sh", pids], {
      signal: stop.signal,
    })
    const there = await pidsIn(pids, 1)

    stop.abort()
    await running
    await vi.waitFor(() => expect(there.filter(alive)).toEqual([]), { timeout: 10_000 })
  }, 20_000)
})

describe("a remote command that can be cancelled but is not", () => {
  it("answers exactly as one that cannot", async () => {
    const argv = ["sh", "-c", `printf "%s|%s" "$1" "$ASKED"; printf "bad\\n" >&2; exit 7`, "sh", "it's $HOME\n*"]
    const opts = { cwd: base, env: { ASKED: "a 'b'" } }
    const plain = await host.run(argv, opts)
    const cancellable = await host.run(argv, { ...opts, signal: new AbortController().signal })

    expect(plain).toEqual({ stdout: "it's $HOME\n*|a 'b'", stderr: "bad\n", exitCode: 7 })
    expect(cancellable).toEqual(plain)
  })
})
