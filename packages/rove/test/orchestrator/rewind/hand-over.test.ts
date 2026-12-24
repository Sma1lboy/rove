import type { ExecHost } from "@sma1lboy/rove-core/exec/exec-host.ts"
import { moveTaskCheckpoints } from "@sma1lboy/rove-core/orchestrator/worktree/checkpoint.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { type Fixture, TASK, hosts, makeFixture } from "./fixture.ts"

vi.setConfig({ testTimeout: 120_000 })
const far = hosts[1]?.[1] as ExecHost
const LOST = { stdout: "", stderr: "Connection reset by peer", exitCode: 255 }
let f: Fixture
beforeEach(() => {
  f = makeFixture(far)
})
afterEach(() => f.clean())

const refs = (id: string) =>
  f.git("for-each-ref", "--format=%(refname:lstrip=4) %(objectname)", `refs/rove/checkpoints/${id}`)

async function saved(count: number) {
  for (let n = 0; n < count; n++) {
    f.put("a.txt", `turn ${n}\n`)
    await f.end()
  }
  return refs(TASK)
}

function losing(from: number, ran: boolean, back = true) {
  const seen = { asked: 0 }
  const host = Object.create(far) as ExecHost
  host.run = async (argv, opts) => {
    const at = seen.asked++
    if (back ? at !== from : at < from) return far.run(argv, opts)
    if (ran && at === from) await far.run(argv, opts)
    return LOST
  }
  return { host, seen }
}
const move = (host: ExecHost, to: string) => moveTaskCheckpoints(f.deps(), host, f.wt, TASK, to)

test("whichever answer is lost once, every checkpoint is handed over", async () => {
  const all = await saved(3)
  const whole = losing(-1, false)
  expect(await move(whole.host, "whole")).toBe(0)
  expect([refs("whole"), refs(TASK)]).toEqual([all, ""])
  const wrong: string[] = []
  for (let step = 0; step < whole.seen.asked; step++)
    for (const ran of [false, true]) {
      for (const line of all.trim().split("\n")) {
        const [n = "", commit = ""] = line.split(" ")
        f.git("update-ref", `refs/rove/checkpoints/${TASK}/${n}`, commit)
      }
      const to = `heir-${step}-${ran}`
      const left = await move(losing(step, ran).host, to)
      if (left !== 0 || refs(to) !== all || refs(TASK) !== "") wrong.push(`${step} ${ran}: ${left} left`)
    }
  expect(wrong).toEqual([])
})

test("when the connection stays away, it says how many were not handed over, and none is gone", async () => {
  const all = await saved(3)
  expect(await move(losing(0, false, false).host, "nobody")).toBe(null)
  expect(await move(losing(3, false, false).host, "heir")).toBe(2)
  expect((refs("heir") + refs(TASK)).split("\n").sort()).toEqual(all.split("\n").sort())
})
