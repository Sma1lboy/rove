import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { type Fixture, hosts, makeFixture } from "./fixture.ts"

vi.setConfig({ testTimeout: 60_000 })
const [, far] = hosts.map(([, exec]) => exec) as [never, (typeof hosts)[number][1]]
const LOST = { stdout: "", stderr: "connection lost", exitCode: 255 }
const COPY = 'ln "$1" "$2" 2>/dev/null'
let f: Fixture
let mover: Promise<unknown>
beforeEach(() => {
  f = makeFixture(far)
  mover = Promise.resolve()
})
afterEach(async () => {
  f.clean()
  await mover
})

const unfinished = () => f.leftovers().filter((name) => name.includes("rewind"))

async function cutWhileMoving(moves: "slowly" | "never") {
  const { n } = await f.start()
  f.put("a.txt", "agent\n")
  f.put("b.txt", "agent\n")
  await f.end()
  const gate = path.join(f.top, "gate")
  let dead = false
  const host = Object.create(far) as typeof far
  host.run = async (argv, more) => {
    if (dead) return LOST
    if (!argv.some((arg) => arg.includes('> "$work/mover"') && arg.includes(COPY))) return far.run(argv, more)
    dead = true
    const held = `n=0; while [ ! -e "${gate}" ] && [ -e "$work" ] && [ $n -lt 1200 ]; do sleep 0.05; n=$((n + 1)); done`
    const slow = argv.map((arg) => arg.replace(COPY, `${held}; ${COPY}`))
    if (moves === "slowly") mover = far.run(slow, more)
    return LOST
  }
  await expect(f.back(n, {}, f.deps(), host)).rejects.toThrow(/could not be put back yet/)
  const folder = f.git("rev-parse", "--absolute-git-dir").trim()
  const work = path.join(folder, f.leftovers().find((name) => name.startsWith("rove-rewind-")) ?? "none")
  return { n, work, open: () => fs.writeFileSync(gate, "") }
}

test("a move still running there after the wait: nothing is touched until it has ended", async () => {
  const { n, work, open } = await cutWhileMoving("slowly")
  await vi.waitFor(() => expect(f.read("a.txt")).toBe("<gone>"), { timeout: 5_000 })
  await expect(f.plan(n)).rejects.toThrow(/nothing was changed.*still being moved/)
  expect([f.read("a.txt"), f.read("b.txt"), fs.existsSync(work)]).toEqual(["<gone>", "agent\n", true])
  open()
  await mover
  await f.plan(n)
  expect([f.read("a.txt"), f.read("b.txt"), unfinished()]).toEqual(["agent\n", "agent\n", []])
  await f.back(n)
  expect([f.read("a.txt"), f.read("b.txt")]).toEqual(["a0\n", "b0\n"])
})

test("another program that got the number of the move does not hold anything up", async () => {
  const { n, work } = await cutWhileMoving("never")
  const other = spawn("sleep", ["60"])
  fs.writeFileSync(path.join(work, "mover"), `${other.pid}\n`)
  const began = Date.now()
  try {
    await f.plan(n)
  } finally {
    other.kill()
  }
  expect(Date.now() - began).toBeLessThan(8_000)
  expect([f.read("a.txt"), f.read("b.txt"), unfinished()]).toEqual(["agent\n", "agent\n", []])
})

test("the same request asked twice gives the first answer, whatever was edited in between", async () => {
  const { n } = await f.start()
  f.put("a.txt", "agent\n")
  await f.end()
  const { token } = await f.plan(n)
  const { undo } = await f.back(n, { ask: "one", expect: token })
  f.put("a.txt", "a person\n")
  expect(await f.back(n, { ask: "one", expect: token })).toMatchObject({ already: true, undo: { n: undo.n } })
  expect(f.read("a.txt")).toBe("a person\n")
  await expect(f.back(n, { ask: "two", expect: token })).rejects.toThrow(/PLAN_CHANGED|edited since/)
})
