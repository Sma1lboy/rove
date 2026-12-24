import { type ExecHost, LocalExecHost, RemoteExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { type TripStep, inOrder, joined, outputOf } from "@sma1lboy/rove-core/exec/one-trip.ts"
import { beforeEach, describe, expect, test } from "vitest"

const UNREACHABLE = "CHECKPOINT_UNREACHABLE"
const local = new LocalExecHost()
let trips = 0
let lost = false
const far = new RemoteExecHost(
  { host: "h", user: "u", auth: { kind: "key" }, controlPath: "/nowhere" },
  () => ({ stdout: "", stderr: "", exitCode: 0 }),
  async (argv) => {
    trips++
    if (lost) return { stdout: "", stderr: "connection lost", exitCode: 255 }
    return local.run(["sh", "-c", argv.at(-1) ?? ""], { cwd: "/" })
  },
)
beforeEach(() => {
  trips = 0
  lost = false
})

const sh = (script: string, ...args: string[]): TripStep => ({
  run: (exec) => exec.run(["sh", "-c", script, "sh", ...args], { cwd: "/", env: { WORD: "it's" } }),
})

describe("commands asked for at the same moment", () => {
  test("go over in one trip, and each gets its own output, errors and exit code", async () => {
    const exec = joined(far)
    const found = await Promise.all([
      exec.run(["printf", "a\\0b\\n\\n"]),
      exec.run(["sh", "-c", "echo oops >&2; echo 'half'; exit 3"]),
      exec.run(["sh", "-c", 'printf "%s %s" "$WORD" "$(pwd)"'], { cwd: "/", env: { WORD: "it's 🙂" } }),
      exec.exists("/nowhere/at/all"),
    ])
    expect(found).toEqual([
      { stdout: "a\0b\n\n", stderr: "", exitCode: 0 },
      { stdout: "half\n", stderr: "oops\n", exitCode: 3 },
      { stdout: "it's 🙂 /", stderr: "", exitCode: 0 },
      false,
    ])
    expect(trips).toBe(1)
  })

  test("all fail when the connection is lost", async () => {
    lost = true
    const exec = joined(far)
    const found = await Promise.allSettled([exec.run(["true"]), exec.run(["true"])])
    expect(found.map((one) => one.status === "rejected" && one.reason.code)).toEqual(Array(2).fill(UNREACHABLE))
  })

  test("go over one by one when that computer cannot make a temporary folder", async () => {
    const full = Object.create(far) as ExecHost
    full.run = (argv, opts) =>
      far.run(
        argv.map((arg) => arg.replace("mktemp -d", "false")),
        opts,
      )
    const exec = joined(full)
    const found = await Promise.all([exec.run(["echo", "a"]), exec.run(["sh", "-c", "exit 3"])])
    expect(found.map((one) => [one.stdout, one.exitCode])).toEqual([
      ["a\n", 0],
      ["", 3],
    ])
    expect(trips).toBe(3)
  })

  test.each([
    ["with a temporary folder", "mktemp -d"],
    ["without one", "false"],
  ])("never fill the ten sessions an ssh server allows, %s", async (_, temp) => {
    let [open, most] = [0, 0]
    const busy = Object.create(far) as ExecHost
    busy.run = async (argv) => {
      most = Math.max(most, ++open)
      const out = await far.run(argv.map((arg) => arg.replace("mktemp -d", temp)))
      open--
      return out
    }
    const exec = joined(busy)
    const found = await Promise.all(Array.from({ length: 200 }, (_, i) => exec.run(["echo", `${i}`])))
    expect(found.map((one) => one.stdout)).toEqual(Array.from({ length: 200 }, (_, i) => `${i}\n`))
    expect(most).toBeLessThanOrEqual(4)
  })

  test("too much for one command line goes in several trips", async () => {
    const exec = joined(far)
    const long = "x".repeat(40_000)
    const found = await Promise.all([1, 2, 3].map((n) => exec.run(["printf", "%s", `${n}${long}`])))
    expect(found.map((one) => one.stdout)).toEqual([1, 2, 3].map((n) => `${n}${long}`))
    expect(trips).toBe(3)
  })
})

describe.each<[string, ExecHost]>([
  ["this computer", local],
  ["another computer", far],
])("steps in order on %s", (_where, exec) => {
  test("a later step can use what an earlier one said", async () => {
    const found = await inOrder(exec, [sh('echo "one $WORD"'), sh('printf "<%s>" "$1"', `notes=${outputOf(0)} end`)])
    expect(found.map((one) => one.stdout)).toEqual(["one it's\n", "<notes=one it's end>"])
    if (exec.isRemote) expect(trips).toBe(1)
  })

  test("nothing runs after a step that fails, unless that step may fail", async () => {
    const found = await inOrder(exec, [
      { ...sh("echo why >&2; exit 4"), soft: true },
      sh("echo next"),
      sh("exit 5"),
      sh("echo never"),
    ])
    expect(found.map((one) => one.exitCode)).toEqual([4, 0, 5, -1])
    expect([found[0]?.stderr, found[1]?.stdout, found[3]?.stdout]).toEqual(["why\n", "next\n", ""])
  })
})

test("steps in order all fail when the connection is lost", async () => {
  lost = true
  await expect(inOrder(far, [sh("echo a"), sh("echo b")])).rejects.toMatchObject({ code: UNREACHABLE })
})

test("a trip that ends before every command answered is a lost connection, whatever it exits with", async () => {
  const half = Object.create(far) as ExecHost
  half.run = async (argv, opts) => {
    const out = await far.run(argv, opts)
    const stderr = `${out.stderr}Broken pipe\n`
    return { stderr, stdout: out.stdout.slice(0, out.stdout.indexOf("b\n")), exitCode: 1 }
  }
  const steps = [sh("echo a; echo git >&2"), sh("echo b")]
  const lostHere = { code: UNREACHABLE, message: expect.stringMatching(/ \(Broken pipe\)$/) }
  await expect(inOrder(half, steps)).rejects.toMatchObject(lostHere)
  const exec = joined(half)
  await expect(Promise.all(steps.map((step) => step.run(exec)))).rejects.toMatchObject(lostHere)
})
