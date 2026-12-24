import fs from "node:fs"
import { type ExecHost, RemoteExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { fewAtOnce } from "@sma1lboy/rove-core/exec/few-at-once.ts"
import { listCheckpoints, takeCheckpoint } from "@sma1lboy/rove-core/orchestrator/worktree/checkpoint.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { type Fixture, ME, TASK, hosts, makeFixture } from "./fixture.ts"

vi.setConfig({ testTimeout: 600_000 })
const EACH_WAY = process.env.REWIND_LOSE_EACH_WAY === "1"
const far = hosts[1]?.[1] as ExecHost
const LOST = { stdout: "", stderr: "Connection reset by peer", exitCode: 255 }
const KILLED = { stdout: "", stderr: "", exitCode: -1 }
const CUTS = [
  { ran: false, answer: LOST },
  { ran: true, answer: LOST },
  { ran: true, answer: KILLED },
]
interface Cut {
  readonly step: number
  readonly ran: boolean
  readonly answer: typeof LOST
  readonly arrived?: number
}
const PART = /\n[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12} \d+\n/g
const partsOf = (stdout: string) => [...stdout.matchAll(PART)].map((mark) => mark.index + mark[0].length)
const everyCut = (parts: readonly number[]): Cut[] =>
  parts.flatMap((count, step) => [
    ...(EACH_WAY ? CUTS : CUTS.filter((_, i) => i === step % CUTS.length)).map((cut) => ({ step, ...cut })),
    ...Array.from({ length: count }, (_, i) => ({ step, ran: true, answer: LOST, arrived: i + 1 })).filter(
      (_, i) => EACH_WAY || i === step % count,
    ),
  ])
let f: Fixture
beforeEach(() => {
  f = makeFixture(far)
})
afterEach(() => f.clean())

function losing({ step, ran, answer, arrived }: Cut) {
  const seen = { asked: 0, lost: "", parts: [] as number[] }
  const host = Object.create(far) as ExecHost
  host.run = async (argv, opts) => {
    const at = seen.asked++
    if (at !== step) {
      const out = await far.run(argv, opts)
      seen.parts[at] = partsOf(out.stdout).length
      return out
    }
    seen.lost = argv.join(" ").replace(/\s+/g, " ").slice(0, 120)
    const out = ran ? await far.run(argv, opts) : answer
    return arrived ? { ...answer, stdout: out.stdout.slice(0, partsOf(out.stdout)[arrived - 1]) } : answer
  }
  return { host, seen }
}

const all = () => {
  const names = [...new Set(f.git("ls-files", "-co", "-z").split("\0").filter(Boolean))].sort()
  return JSON.stringify({
    files: names.filter((name) => fs.existsSync(f.at(name))).map((name) => [name, f.read(name), f.mode(name)]),
    staged: f.git("ls-files", "-s"),
    folder: f.mode("dir"),
    branch: [f.git("symbolic-ref", "HEAD"), f.git("rev-parse", "HEAD")],
  })
}

async function work() {
  f.put("dir/old.txt", "old\n")
  f.git("add", "-A")
  f.git("commit", "-qm", "old")
  const { n } = await f.start()
  f.put("a.txt", "staged\n")
  f.git("add", "a.txt")
  f.put("a.txt", "agent\n", 0o600)
  f.put("b.txt", "b0\n", 0o755)
  f.put("dir/old.txt", "staged old\n")
  f.git("add", "dir/old.txt")
  f.put("dir/old.txt", "new\n")
  fs.chmodSync(f.at("dir"), 0o700)
  await f.end()
  return n
}

async function goThere(to: number, undo: object) {
  const before = all()
  const whole = losing({ step: -1, ran: false, answer: LOST })
  const back = (host?: ExecHost) => f.back(to, undo, f.deps(), host)
  const went = await back(whole.host)
  const after = all()
  await f.undo(went.undo.n)
  expect([all() === before, after === before]).toEqual([true, false])

  expect(Math.max(...whole.seen.parts)).toBeGreaterThan(1)
  const wrong: string[] = []
  for (const cut of everyCut(whole.seen.parts)) {
    const { host, seen } = losing(cut)
    const say = (what: string) =>
      wrong.push(`${cut.step} ${cut.ran ? `ran, ${cut.arrived ?? 0} arrived` : "never ran"} ${what} | ${seen.lost}`)
    const first = await back(host).catch((err: unknown) => String(err))
    if (typeof first === "string") {
      if (!first.includes("CHECKPOINT_UNREACHABLE: ")) say(`does not say the connection was lost: ${first}`)
      const half = first.includes("could not be put back yet")
      if (!half && all() !== before) say(`changed something: ${first}`)
      if (!half && !f.leftovers().some((name) => name.includes("rewind"))) continue
      await f.plan(to, undo)
      if (![before, after].includes(all())) say("half of it is left")
    }
    const { undo: point } = typeof first === "string" ? await back() : first
    if (all() !== after) say("did not go there whole")
    await f.undo(point.n)
    if (all() !== before) say("undo lost something")
  }
  expect(wrong).toEqual([])
}

test("whichever command loses its answer while going back: files, staging area and branch are whole", async () => {
  await goThere(await work(), {})
})

test.runIf(EACH_WAY)("whichever command loses its answer during an undo: the same", async () => {
  const { undo } = await f.back(await work())
  await goThere(undo.n, { undo: true })
})

test("whichever command loses its answer: a checkpoint is saved whole or not at all", async () => {
  await work()
  const take = (host: ExecHost) => takeCheckpoint(f.deps(), host, f.wt, TASK, { kind: "start", who: ME, by: [] })
  const kept = (ref: string) => {
    const { notes, tree } = saved.get(ref) ?? { notes: "", tree: "" }
    return `${tree} ${f.git("rev-parse", `${notes}^{tree}`)}`
  }
  const saved = new Map<string, { notes?: string; tree: string }>()
  const whole = losing({ step: -1, ran: false, answer: LOST })
  const { checkpoint } = await take(whole.host)
  for (const one of await f.list()) saved.set(one.ref, one)
  const right = kept(checkpoint.ref)
  expect(Math.max(...whole.seen.parts)).toBeGreaterThan(1)
  const wrong: string[] = []
  for (const cut of everyCut(whole.seen.parts)) {
    const { host, seen } = losing(cut)
    const said = await take(host).then(
      () => "",
      (err: unknown) => String(err),
    )
    if (said && !said.includes("CHECKPOINT_UNREACHABLE: "))
      wrong.push(`${cut.step}, ${cut.arrived ?? 0} arrived: ${said} | ${seen.lost}`)
    for (const one of await f.list()) {
      if (saved.has(one.ref)) continue
      saved.set(one.ref, one)
      if (kept(one.ref) !== right)
        wrong.push(`${cut.step}, ${cut.arrived ?? 0} arrived: saved something else | ${seen.lost}`)
    }
  }
  expect(wrong).toEqual([])
})

test("a list that was never answered is not an empty one", async () => {
  await f.start()
  await expect(
    listCheckpoints(f.deps(), losing({ step: 0, ran: false, answer: LOST }).host, f.wt, TASK),
  ).rejects.toThrow(/^CHECKPOINT_UNREACHABLE: /)
})

test("a command's own 255 is told apart from ssh's, and only where it is asked for", async () => {
  const own = ["sh", "-c", "exit 255"]
  const at = { cwd: f.wt }
  expect((await far.run(own, at)).exitCode).toBe(255)
  expect((await far.run(own, { ...at, tellLost: true })).exitCode).toBe(254)
  expect((await far.run(["sh", "-c", 'exit "$1"', "sh", "7"], { ...at, tellLost: true })).exitCode).toBe(7)
  const gone = new RemoteExecHost(
    { host: "h", user: "u", auth: { kind: "key" }, controlPath: "/nowhere" },
    () => ({ stdout: "", stderr: "", exitCode: 0 }),
    async () => LOST,
  )
  await expect(fewAtOnce(gone).exists("/anywhere")).rejects.toThrow(/^CHECKPOINT_UNREACHABLE: .*reset by peer/)
  expect((await gone.run(own, { ...at, tellLost: true })).exitCode).toBe(255)
})
