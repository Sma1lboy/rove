import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import { machineExecArgv } from "@sma1lboy/rove-core/machines/relay/exec-shim.ts"
import { REMOTE_WORKSPACE_FILE, remoteWorkspaceDir, rxPath } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { renewWindowsLinks } from "@sma1lboy/rove-core/machines/windows/renew.ts"
import { RX_MARKER, windowsRxScript } from "@sma1lboy/rove-core/machines/windows/rx.ts"
import { beforeEach, describe, expect, it, vi } from "vitest"

const FAKE_SSH = `#!/bin/sh
echo "$*" >> "$BASE/calls"
for a; do
  [ "$was" = -E ] && log=$a
  case $a in LocalCommand=*) connected=\${a#LocalCommand=} ;; esac
  was=$a; last=$a
done
echo "\${#last}" >> "$BASE/lengths"
left=$(cat "$BASE/drop" 2>/dev/null || echo 0)
if [ "$left" -gt 0 ]; then
  echo $((left - 1)) > "$BASE/drop"
  [ -e "$BASE/locked" ] || echo "kex_exchange_identification: read: Connection reset by peer" >> "$log"
  echo "Connection reset by 10.0.0.2 port 22" >> "$log"
  exit 255
fi
sh -c "$connected"
[ -e "$BASE/lose" ] && { echo ran >> "$BASE/ran"; echo "Connection reset by 10.0.0.2 port 22" >> "$log"; exit 255; }
case $last in
  *-EncodedCommand*)
    script=$(printf %s "$last" | sed 's/.*-EncodedCommand //; s/;.*//' | base64 -d | iconv -f UTF-16LE -t UTF-8)
    printf 'banner\\n${RX_MARKER}\\r\\n'
    given=$(printf '%s\\n' "$script" | sed -n "s/^\\$f = '\\(.*\\)'$/\\1/p")
    [ -n "$given" ] && exec sh "$given"
    printf '%s\\n' "$script" | sed -n "s/.*FromBase64String('\\([^']*\\)'.*/\\1/p" | base64 -d > "$BASE/script.$$"
    [ -e "$BASE/short" ] && head -c 100 | exec sh "$BASE/script.$$"
    exec sh "$BASE/script.$$" ;;
  *) exec sh -c "$last" ;;
esac
`

const WIN = {
  alias: "win",
  host: "win.example.com",
  auth: { kind: "key" },
  sockets: { daemon: "C:\\Users\\me\\.rove\\daemon.sock", pty: "\\\\.\\pipe\\rove-pty" },
} as unknown as MachineEntry

let base: string
let rx: string
let env: NodeJS.ProcessEnv

const run = (command: string, input = "") => spawnSync(rx, [command], { input, encoding: "utf8", env, timeout: 20_000 })
const lines = (file: string) => readFileSync(join(base, file), "utf8").trim().split("\n")
const leftOver = () => readdirSync(join(base, "tmp")).filter((name) => name.startsWith("rove-ssh."))

function ended(child: ChildProcess): Promise<number | null> {
  return new Promise((done) => child.on("close", done))
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "rove-win-rx-"))
  mkdirSync(join(base, "tmp"))
  writeFileSync(join(base, "ssh"), FAKE_SSH, { mode: 0o755 })
  writeFileSync(join(base, "cygpath"), '#!/bin/sh\necho "$2"\n', { mode: 0o755 })
  env = {
    ...process.env,
    BASE: base,
    TMPDIR: join(base, "tmp"),
    HOME: base,
    ROVE_HOME_DIR: base,
    PATH: `${base}:${process.env.PATH}`,
  }
  rx = join(base, "rx")
  writeFileSync(rx, windowsRxScript(machineExecArgv("win", WIN, base), "C:\\w", false), { mode: 0o755 })
})

describe.skipIf(process.platform === "win32")("rx to a Windows computer", () => {
  it("passes stdin to its end, output, errors and the exit code through, over a connection of its own", () => {
    const input = `${"x".repeat(200_000)}\nno newline`
    expect(run("cat; printf oops >&2; exit 7", input)).toMatchObject({ status: 7, stdout: input, stderr: "oops" })
    expect(lines("calls")).toHaveLength(1)
    expect(lines("calls")[0]).not.toMatch(/ControlMaster|ControlPath/)
    expect(leftOver()).toEqual([])
    const { sockets: _, ...linux } = WIN
    expect(machineExecArgv("linux", linux, base)).toContain("ControlMaster=auto")
  })

  it("hands a long command over whole, under cmd's line limit, and leaves its stdin to the command", () => {
    writeFileSync(rx, windowsRxScript(machineExecArgv("win", WIN, base), "C:\\w", true))
    const command = `: ${"é".repeat(20_000)}; cat; echo it ran; exit 3`
    expect(run(command, "typed\n")).toMatchObject({ status: 3, stdout: "typed\nit ran\n", stderr: "" })
    expect(Math.max(...lines("lengths").map(Number))).toBeLessThan(8191)
  })

  it("does not run a long command of which only a part arrived", () => {
    writeFileSync(join(base, "short"), "")
    const res = run(`echo ran >> "$BASE/ran"; : ${"x".repeat(40_000)}`)
    expect(res.status).toBe(255)
    expect(res.stderr).toContain("did not run")
    expect(existsSync(join(base, "ran"))).toBe(false)
  })

  it("tries again when Windows turns the connection away, and runs the command once with its stdin", () => {
    writeFileSync(join(base, "drop"), "2")
    expect(run('echo ran >> "$BASE/ran"; cat', "in\n")).toMatchObject({ status: 0, stdout: "in\n", stderr: "" })
    expect(lines("calls")).toHaveLength(3)
    expect(lines("ran")).toHaveLength(1)
  }, 30_000)

  it("names a locked account when Windows keeps dropping the sign-in, and only then", () => {
    writeFileSync(join(base, "sleep"), "#!/bin/sh\n", { mode: 0o755 })
    writeFileSync(join(base, "drop"), "99")
    const busy = run("true")
    expect(busy.status).toBe(255)
    expect(busy.stderr).not.toContain("locked")
    writeFileSync(join(base, "locked"), "")
    writeFileSync(join(base, "drop"), "99")
    const locked = run("true")
    expect(locked.status).toBe(255)
    expect(locked.stderr).toContain("may be locked")
  })

  it("never runs a command again that may have started", () => {
    writeFileSync(join(base, "lose"), "")
    const res = run("true")
    expect(res.status).toBe(255)
    expect(res.stderr).toContain("Connection reset")
    expect(res.stderr).not.toContain("locked")
    expect(lines("ran")).toHaveLength(1)
  })

  it.each([
    ["SIGTERM", 143],
    ["SIGINT", 130],
    ["SIGHUP", 129],
  ] as const)(
    "on %s closes its connection and leaves nothing behind",
    async (signal, code) => {
      const child = spawn(rx, ['echo $$ > "$BASE/pid"; exec sleep 300'], { stdio: ["pipe", "ignore", "ignore"], env })
      const end = ended(child)
      await vi.waitFor(() => expect(lines("pid")[0]).toMatch(/^\d+$/), { timeout: 10_000 })
      child.kill(signal)
      expect(await end).toBe(code)
      expect(spawnSync("kill", ["-0", lines("pid")[0] ?? ""]).status).not.toBe(0)
      expect(leftOver()).toEqual([])
    },
    20_000,
  )
})

describe.skipIf(process.platform === "win32")("rove machine exec to a Windows computer", () => {
  it("has a connection of its own, tries again when it is turned away, and ends with Ctrl+C", async () => {
    const resolve = createRequire(import.meta.url).resolve
    writeFileSync(
      join(base, "run.ts"),
      `import { addMachine } from ${JSON.stringify(resolve("@sma1lboy/rove-core/machines/registry.ts"))}
import { machineExec } from ${JSON.stringify(resolve("../../src/cli/machine/machine-exec.ts"))}
const { alias, ...config } = ${JSON.stringify(WIN)}
addMachine(alias, config)
process.exit(await machineExec(process.argv.slice(2)))
`,
    )
    const exec = (command: string) => ["run", join(base, "run.ts"), "win", command]
    writeFileSync(join(base, "drop"), "1")
    const res = spawnSync("bun", exec("cat; printf oops >&2; exit 7"), { input: "in\n", encoding: "utf8", env })
    expect(res).toMatchObject({ status: 7, stdout: "in\n", stderr: "oops" })
    expect(lines("calls")).toHaveLength(2)
    expect(lines("calls").join("\n")).not.toMatch(/ControlMaster|ControlPath/)

    const child = spawn("bun", exec('echo $$ > "$BASE/pid"; exec sleep 300'), { env, detached: true, stdio: "ignore" })
    const end = ended(child)
    await vi.waitFor(() => expect(lines("pid")[0]).toMatch(/^\d+$/), { timeout: 10_000 })
    process.kill(-(child.pid as number), "SIGINT")
    expect(await end).toBe(130)
    expect(spawnSync("kill", ["-0", lines("pid")[0] ?? ""]).status).not.toBe(0)
    expect(leftOver()).toEqual([])
  }, 40_000)
})

describe("sessions that already work on a Windows computer", () => {
  it("get the current rx, unless their link is to another computer that had the same name", () => {
    const link = (path: string, target: string) => {
      const dir = remoteWorkspaceDir("win", path, "app", base)
      mkdirSync(join(dir, "bin"), { recursive: true })
      writeFileSync(join(dir, REMOTE_WORKSPACE_FILE), JSON.stringify({ machine: "win", taskId: "T", path }))
      writeFileSync(rxPath(dir), `#!/bin/sh\nif [ \${#enc} -gt 7000 ]; then\n'ssh' '--' '${target}'\n`)
      return rxPath(dir)
    }
    const mine = link("C:\\a", "win.example.com")
    const other = link("C:\\b", "elsewhere.example.com")
    const before = readFileSync(other, "utf8")
    renewWindowsLinks(base, [WIN])
    expect(readFileSync(mine, "utf8")).toBe(windowsRxScript(machineExecArgv("win", WIN, base), "C:\\a", true))
    expect(readFileSync(other, "utf8")).toBe(before)
  })
})
