import { type ChildProcess, spawn } from "node:child_process"
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type RemoteProcess, announcedProcess } from "@sma1lboy/rove-core/exec/remote-stop.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const resolve = createRequire(import.meta.url).resolve
const EXEC = resolve("../../src/cli/machine/machine-exec.ts")
const REGISTRY = resolve("@sma1lboy/rove-core/machines/registry.ts")

const FAKE_SSH = `#!/bin/sh
for last; do :; done
[ -e "$BASE/down" ] && exit 255
[ -e "$BASE/other" ] && last=$(printf %s "$last" | sed "s/\\"\\$PPID\\"/$(cat "$BASE/other")/")
exec 3<&0
sh -c "$last" <&3 3<&- &
wait $!
c=$?
case "$last" in *"sleep 300"*) while [ -e "$BASE/held" ]; do sleep 0.1; done ;; esac
exit $c
`

const STUBBORN = `trap "" TERM; echo $$ >> "$BASE/pids"; sh -c 'echo $$ >> "$BASE/pids"; while :; do sleep 1; done'; :`

let base: string
let there: number[] = []

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function exec(...argv: string[]) {
  const child: ChildProcess = spawn("bun", [join(base, "run.ts"), ...argv], {
    env: { ...process.env, HOME: base, ROVE_HOME_DIR: base, BASE: base, PATH: `${base}:${process.env.PATH}` },
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
  })
  let out = ""
  let err = ""
  child.stdout?.on("data", (chunk) => {
    out += chunk
  })
  child.stderr?.on("data", (chunk) => {
    err += chunk
  })
  const done = new Promise<{ code: number | null; out: string; err: string }>((ended) =>
    child.on("close", (code) => ended({ code, out, err })),
  )
  return { child, done }
}

async function started(count: number): Promise<number[]> {
  const file = join(base, "pids")
  await vi.waitFor(
    () => expect(existsSync(file) && readFileSync(file, "utf8").trim().split("\n")).toHaveLength(count),
    { timeout: 10_000 },
  )
  there = readFileSync(file, "utf8").trim().split("\n").map(Number)
  return there
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "rove-exec-stop-"))
  writeFileSync(join(base, "ssh"), FAKE_SSH)
  chmodSync(join(base, "ssh"), 0o755)
  writeFileSync(
    join(base, "run.ts"),
    `import { addMachine } from ${JSON.stringify(REGISTRY)}
import { machineExec } from ${JSON.stringify(EXEC)}
addMachine("box", { host: "box.example.com", auth: { kind: "key" } })
process.exit(await machineExec(process.argv.slice(2)))
`,
  )
})

afterEach(() => {
  for (const pid of there.splice(0)) if (alive(pid)) process.kill(pid, "SIGKILL")
})

describe("rove machine exec over ssh", () => {
  it("ends the command there when its time is up, also one that ignores the polite request", async () => {
    const { done } = exec("--timeout", "3", "box", STUBBORN)
    const pids = await started(2)
    const { code, err } = await done
    expect(code).toBe(124)
    expect(err).not.toContain("\x1e")
    expect(err).not.toContain("may still")
    expect(pids.filter(alive)).toEqual([])
  }, 30_000)

  it("ends the command there on Ctrl-C, which reaches ssh at the same moment", async () => {
    const { child, done } = exec("box", STUBBORN)
    const pids = await started(2)
    process.kill(-(child.pid as number), "SIGINT")
    expect(await done).toMatchObject({ code: 130, out: "" })
    expect(pids.filter(alive)).toEqual([])
  }, 30_000)

  it("says that the command may go on when the computer cannot be reached to stop it", async () => {
    const { child, done } = exec("box", `exec >/dev/null 2>&1; ${STUBBORN}`)
    await started(2)
    writeFileSync(join(base, "down"), "")
    child.kill("SIGTERM")
    const { code, err } = await done
    expect(code).toBe(143)
    expect(err).toContain("may still be running there")
  }, 30_000)

  it("ends nothing when the process id has passed to another process, and says so", async () => {
    const other = spawn("sleep", ["300"])
    const pid = other.pid as number
    try {
      const second = Math.floor(Date.now() / 1000)
      await vi.waitFor(() => expect(Math.floor(Date.now() / 1000)).toBeGreaterThan(second + 1), { timeout: 5_000 })
      writeFileSync(join(base, "other"), String(pid))
      const { child, done } = exec("box", `exec >/dev/null 2>&1; echo $$ >> "$BASE/pids"; exec sleep 300`)
      await started(1)
      child.kill("SIGTERM")
      const { code, err } = await done
      expect(code).toBe(143)
      expect(err).toContain("may still be running there")
      expect(other.exitCode ?? other.signalCode).toBe(null)
      expect(there.filter(alive)).toEqual(there)
    } finally {
      other.kill("SIGKILL")
    }
  }, 30_000)

  it("says that the command may go on when only what it left in the background is there", async () => {
    writeFileSync(join(base, "held"), "")
    const left = `sh -c 'echo $PPID $$ | tr " " "\\n" > "$BASE/pids"; exec sleep 300 >/dev/null 2>&1' &`
    const { child, done } = exec("box", left)
    const [shell = 0, behind = 0] = await started(2)
    await vi.waitFor(() => expect(alive(shell)).toBe(false), { timeout: 5_000 })
    child.kill("SIGTERM")
    const { code, err } = await done
    expect(code).toBe(143)
    expect(err).toContain("may still be running there")
    expect(alive(behind)).toBe(true)
  }, 30_000)

  it("changes nothing about a command that ends by itself", async () => {
    const { child, done } = exec("--cwd", base, "box", `cat; printf 'to stderr' >&2; pwd >&2; exit 7`)
    child.stdin?.end("a\nb")
    const { code, out, err } = await done
    expect({ code, out }).toEqual({ code: 7, out: "a\nb" })
    expect(err).toMatch(/^to stderr\/.*rove-exec-stop-\w+\n$/)
  }, 30_000)
})

it("the line that names the process is taken out wherever the chunks are cut", () => {
  const sent = Buffer.from("warning \x1e?\n\x1em1 4321 Wed Dec 23 1:02:03 2026 \r\nké")
  for (let cut = 0; cut <= sent.length; cut++) {
    const passed: Buffer[] = []
    const found: RemoteProcess[] = []
    const read = announcedProcess(
      "m1",
      (process) => found.push(process),
      (chunk) => passed.push(chunk),
    )
    for (const chunk of [sent.subarray(0, cut), sent.subarray(cut)]) read(chunk)
    read()
    expect([found, Buffer.concat(passed).toString()]).toEqual([
      [{ pid: 4321, born: "Wed Dec 23 1:02:03 2026 " }],
      "warning \x1e?\nké",
    ])
  }
})
