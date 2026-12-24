import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { rxScript } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const SHARED_SSH = `#!${process.execPath}
const child = require("node:child_process").spawn("sh", ["-c", process.argv.at(-1)], { detached: true })
const readerGone = () => child.stdout.destroy()
process.stdin.pipe(child.stdin)
child.stdin.on("error", () => {})
child.stdout.on("data", (chunk) => process.stdout.write(chunk))
process.stdout.on("error", readerGone)
child.stderr.pipe(process.stderr)
process.on("SIGTERM", () => { child.stdin.end(); readerGone() })
child.on("close", (code) => process.stdout.write("", () => process.exit(code ?? 255)))
`

let base: string
let rx: string
const started: number[] = []

const alive = (pid: number) => spawnSync("kill", ["-0", String(pid)]).status === 0

async function pidsIn(file: string, count: number): Promise<number[]> {
  await vi.waitFor(
    () => {
      expect(existsSync(file)).toBe(true)
      expect(readFileSync(file, "utf8").trim().split("\n")).toHaveLength(count)
    },
    { timeout: 10_000 },
  )
  const pids = readFileSync(file, "utf8").trim().split("\n").map(Number)
  started.push(...pids)
  return pids
}

function start(command: string): ChildProcess {
  return spawn("sh", [rx, command], { stdio: "ignore" })
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "rove-rx-stop-"))
  rx = join(base, "rx")
  const ssh = join(base, "ssh")
  writeFileSync(ssh, SHARED_SSH, { mode: 0o755 })
  writeFileSync(rx, rxScript([ssh], base))
})

afterEach(() => {
  for (const pid of started.splice(0)) if (alive(pid)) process.kill(pid, "SIGKILL")
})

describe("a command sent with rx", () => {
  it.each([
    ["rx is stopped and the shared connection stays", "SIGTERM"],
    ["the connection is lost", "SIGKILL"],
  ] as const)(
    "ends on the other computer, with its children, when %s",
    async (_when, signal) => {
      const running = start("trap '' TERM; sleep 300 & echo $$ >> pids; echo $! >> pids; while :; do sleep 1; done")
      const pids = await pidsIn(join(base, "pids"), 2)
      expect(pids.map(alive)).toEqual([true, true])
      running.kill(signal)
      await vi.waitFor(() => expect(pids.map(alive)).toEqual([false, false]), { timeout: 15_000, interval: 200 })
    },
    30_000,
  )

  it("is finished, not cut short, when the reader of its output leaves and it prints nothing more", async () => {
    const command = "trap '' PIPE; while echo line; do sleep 0.05; done 2>/dev/null; sleep 1; echo finished > done"
    const res = spawnSync("sh", ["-c", 'sh "$1" "$2" | head -2', "sh", rx, command], { input: "", encoding: "utf8" })
    expect(res.stdout).toBe("line\nline\n")
    await vi.waitFor(() => expect(readFileSync(join(base, "done"), "utf8")).toBe("finished\n"), { timeout: 10_000 })
  })

  it("ends at its next line when the reader of its output leaves", async () => {
    spawnSync("sh", ["-c", 'sh "$1" "$2" | head -2', "sh", rx, "echo $$ > pids; exec yes"], { input: "" })
    const [pid = 0] = await pidsIn(join(base, "pids"), 1)
    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 10_000 })
  })

  it("leaves a server it started running once the command itself has finished", async () => {
    const res = spawnSync("sh", [rx, "sleep 300 </dev/null >/dev/null 2>&1 & echo $! > pids"], { encoding: "utf8" })
    expect(res).toMatchObject({ status: 0, stdout: "", stderr: "" })
    const [server = 0] = await pidsIn(join(base, "pids"), 1)
    expect(alive(server)).toBe(true)
  })

  it("adds nothing to what the command prints, and passes stdin and a killed command's exit code through", () => {
    const run = (command: string, input = "") => spawnSync("sh", [rx, command], { input, encoding: "utf8" })
    expect(run("cat; printf oops >&2; exit 7", "in\n")).toMatchObject({ status: 7, stdout: "in\n", stderr: "oops" })
    expect(run("kill -KILL $$")).toMatchObject({ status: 137, stdout: "", stderr: "" })
  })
})
