import { isProcessAlive } from "@sma1lboy/rove-daemon/daemon/infra/process-alive.ts"
import { afterEach, describe, expect, it } from "vitest"
import { type Turn, WorkflowWorld, agentSteps } from "./workflow-fixtures.ts"

const TWO_ROUNDS = `
  const seen = [Date.now(), new Date().getTime(), Math.random()]
  log(JSON.stringify(seen))
  const out = []
  for (const round of [1, 2]) {
    const draft = await wait(agent({ engine: "omp" }, { tree: "draft", mode: "write", prompt: "Write " + round }))
    out.push((await wait(agent({ engine: "codex" }, { tree: { at: draft.head }, prompt: "Check " + round }))).data)
  }
  return { out, seen }
`
const nameOf = (turn: Turn): string => turn.prompt.split("\n", 1)[0] ?? ""

describe("workflow recovery", { timeout: 60_000 }, () => {
  let world: WorkflowWorld

  afterEach(() => world.dispose())

  it("continues the second round after the daemon is killed, with no step run twice and the same clock", async () => {
    world = await new WorkflowWorld().open()
    world.answer = (turn) => (nameOf(turn) === "Write 2" ? undefined : { summary: `${nameOf(turn)} ok` })
    const id = await world.run(TWO_ROUNDS)
    const open = await world.turn(3)
    const seen = JSON.parse((await world.logs(id))[0] ?? "null")
    await world.restartAsAfterKill()
    expect((await world.workflows.status(id)).status).toBe("running")
    await world.reply(open, { summary: "done late" })
    const done = await world.reaches(id, "done")
    expect(done.result).toEqual({ out: ["Check 1 ok", "Check 2 ok"], seen })
    expect(world.turns.map(nameOf)).toEqual(["Write 1", "Check 1", "Write 2", "Check 2"])
    await world.until(() => world.notices.length > 0)
    expect(world.notices).toHaveLength(1)
  })

  it("adopts a session whose start was never confirmed instead of starting another", async () => {
    world = await new WorkflowWorld().open()
    world.loseNextReply = true
    const id = await world.run(`return (await wait(agent({ engine: "omp" }, { prompt: "Open a PR" }))).data`)
    const only = await world.turn(1)
    await world.restartAsAfterKill()
    await world.reply(only, { summary: "opened" })
    expect((await world.reaches(id, "done")).result).toBe("opened")
    expect(world.turns).toHaveLength(1)
  })

  it("ends a script that neither starts nor awaits anything, but not one that waits for a session", async () => {
    world = await new WorkflowWorld().open()
    const waiting = await world.run(`return (await wait(agent({ engine: "omp" }, { prompt: "Slow" }))).data`)
    const slow = await world.turn(1)
    const stuck = await world.run(`log("up"); await new Promise(() => {})`)
    await world.logs(stuck)
    world.timing.idleMs = 300
    expect((await world.reaches(stuck, "failed")).reason).toContain("without starting or awaiting a step")
    expect((await world.workflows.status(waiting)).status).toBe("running")
    await world.reply(slow, { summary: "worth it" })
    expect((await world.reaches(waiting, "done")).result).toBe("worth it")
  })

  it("kills a script that spins in a synchronous endless loop", async () => {
    world = await new WorkflowWorld().open()
    const id = await world.run(`
      log(String(process.pid))
      await new Promise((resolve) => setTimeout(resolve, 0))
      for (;;) {}
    `)
    const pid = Number((await world.logs(id))[0])
    expect(isProcessAlive(pid)).toBe(true)
    world.timing.idleMs = 300
    expect((await world.reaches(id, "failed")).reason).toContain("without starting or awaiting a step")
    await world.until(() => !isProcessAlive(pid))
  })

  it("still collects a running session when the script failed and the daemon was killed after that", async () => {
    world = await new WorkflowWorld().open()
    const id = await world.run(`
      const slow = agent({ engine: "omp" }, { prompt: "Slow" })
      await wait(agent({ engine: "omp" }, { prompt: "Fast" }))
      throw new Error("script bug " + slow.step)
    `)
    await world.turn(2)
    const [slow, fast] = ["Slow", "Fast"].map((name) => world.turns.find((turn) => nameOf(turn) === name) as Turn)
    await world.reply(fast as Turn, { summary: "ok" })
    await world.reaches(id, "failed")
    await world.restartAsAfterKill()
    await world.reply(slow as Turn, { summary: "late but kept" })
    const kept = await world.shows(id, (view) => agentSteps(view).every((step) => step.status === "done"))
    expect(agentSteps(kept)[0]?.result).toMatchObject({ data: "late but kept" })
    expect(world.turns).toHaveLength(2)
  })
})
