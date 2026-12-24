import { expect, test } from "vitest"
import { takeCheckpoint } from "@sma1lboy/rove-core/orchestrator/worktree/checkpoint.ts"
import { ME, TASK, hosts, makeFixture } from "./fixture.ts"
import { ssh } from "./zz-ssh.ts"

const median = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? 0
test("trips and time", { timeout: 900_000 }, async () => {
  const f = makeFixture(hosts[0]![1])
  let trips = 0
  const host = Object.create(ssh) as typeof ssh
  host.run = (argv, opts) => {
    trips++
    return ssh.run(argv, opts)
  }
  const seen: Record<string, { ms: number[]; trips: number[] }> = {}
  const timed = async <T>(what: string, body: () => Promise<T>): Promise<T> => {
    trips = 0
    const from = performance.now()
    const got = await body()
    const one = (seen[what] ??= { ms: [], trips: [] })
    one.ms.push(Math.round(performance.now() - from))
    one.trips.push(trips)
    return got
  }
  await ssh.run(["true"])
  for (let round = 0; round < 11; round++) {
    const { n } = await f.start()
    f.put("a.txt", `staged ${round}\n`)
    f.git("add", "a.txt")
    f.put("a.txt", `agent ${round}\n`)
    f.put("new.txt", `agent ${round}\n`)
    await timed("save a checkpoint", () => takeCheckpoint(f.deps(), host, f.wt, TASK, { by: [ME] }))
    const { undo } = await timed("go back", () => f.back(n, {}, f.deps(), host))
    await timed("undo that", () => f.back(undo.n, { undo: true }, f.deps(), host))
    expect(f.read("a.txt")).toBe(`agent ${round}\n`)
  }
  for (const [what, { ms, trips }] of Object.entries(seen))
    console.log(`TIME ${process.env.LABEL} ${what}: ${median(trips)} trips, ${median(ms)} ms | ${trips} | ${ms}`)
  f.clean()
})
