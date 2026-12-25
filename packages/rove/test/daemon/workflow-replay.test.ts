import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { WorkflowWorld, agentSteps } from "./workflow-fixtures.ts"

const look = (what: string) => `await wait(agent({ engine: "omp" }, { prompt: "${what}" }))\n`
const publish = (what: string) =>
  `const out = (await wait(agent({ engine: "omp" }, { mode: "write", prompt: "${what}" }))).data\n`
const FAIL = `throw new Error("stop here")`

describe("work that was already done", { timeout: 60_000 }, () => {
  let world: WorkflowWorld

  beforeEach(async () => {
    world = await new WorkflowWorld().open()
  })
  afterEach(() => world.dispose())

  const names = () => world.turns.map((turn) => turn.prompt.split("\n", 1)[0])

  it("keeps an unchanged writing step whose commit is still there, although a step before it changed", async () => {
    world.answer = (turn) => ({ summary: `did ${turn.prompt.split("\n", 1)[0]}` })
    const id = await world.run(look("Read A") + publish("Publish") + FAIL)
    await world.reaches(id, "failed")
    await world.workflows.resume(id, { script: `${look("Read B")}${publish("Publish")}return out` })
    expect((await world.reaches(id, "done")).result).toBe("did Publish")
    expect(names()).toEqual(["Read A", "Publish", "Read B"])
  })

  it("finds a finished writing step again when the edited script puts another step before it", async () => {
    world.answer = (turn) => ({ summary: `did ${turn.prompt.split("\n", 1)[0]}` })
    const id = await world.run(publish("Publish") + FAIL)
    await world.reaches(id, "failed")
    await world.workflows.resume(id, { script: `${look("Read A")}${publish("Publish")}return out` })
    expect((await world.reaches(id, "done")).result).toBe("did Publish")
    expect(names()).toEqual(["Publish", "Read A"])
  })

  it("waits for the user when an earlier version never reported, even if its worktree is untouched", async () => {
    const id = await world.run(`${publish("Open a PR")}return out`)
    await world.turn(1)
    await world.shows(id, (view) => agentSteps(view)[0]?.status === "running")
    await world.workflows.stop(id)
    await world.reaches(id, "stopped")
    await world.workflows.resume(id, { script: `${publish("Open a better PR")}return out` })
    expect((await world.reaches(id, "paused")).reason).toContain("never reported back")
    expect(world.turns).toHaveLength(1)
    world.answer = () => ({ summary: "PR 12" })
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "done")).result).toBe("PR 12")
    expect(world.turns).toHaveLength(2)
  })

  it("pauses, and does not fail, when the agent limit is lowered below the finished steps", async () => {
    world.limits.agents = 3
    world.answer = () => ({ summary: "ok" })
    const id = await world.run(look("A") + look("B") + look("C") + FAIL)
    await world.reaches(id, "failed")
    world.limits.agents = 2
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "paused")).reason).toContain("workflow.maxAgents")
    world.limits.agents = 3
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "failed")).reason).toContain("stop here")
    expect(world.turns).toHaveLength(3)
  })

  it("does not count a finished step twice toward the limit when an edited script keeps it", async () => {
    world.limits.agents = 2
    world.answer = (turn) => ({ summary: `did ${turn.prompt.split("\n", 1)[0]}` })
    const id = await world.run(publish("Publish") + FAIL)
    await world.reaches(id, "failed")
    await world.workflows.resume(id, { script: `${look("Read A")}${publish("Publish")}return out` })
    expect((await world.reaches(id, "done")).agents).toBe(2)
  })

  it("hands a changed writing step the worktree and commit of its earlier version", async () => {
    world.answer = () => ({ summary: "ok" })
    const id = await world.run(publish("Publish") + FAIL)
    await world.reaches(id, "failed")
    await world.workflows.resume(id, { script: `${publish("Publish with a title")}return out` })
    await world.reaches(id, "done")
    expect(world.turns).toHaveLength(2)
    expect(world.turns[1]?.params).toMatchObject({ parent: "task-1", "no-worktree": true })
    expect(world.turns[1]?.prompt).toContain("commit abc00001, clean")
    expect(world.turns[1]?.prompt).toContain('Its last report: "ok"')
  })

  it("stops for a check when the worktree is not as recorded, and starts once after the resume", async () => {
    world.answer = () => ({ summary: "ok" })
    const id = await world.run(publish("Publish") + FAIL)
    await world.reaches(id, "failed")
    const surprise = world.commit("task-1")
    await world.workflows.resume(id, { script: `${publish("Publish again")}return out` })
    expect((await world.reaches(id, "paused")).reason).toContain(surprise)
    expect(world.turns).toHaveLength(1)
    await world.workflows.resume(id, {})
    await world.reaches(id, "done")
    expect(world.turns).toHaveLength(2)
    expect(world.turns[1]?.params).toMatchObject({ parent: "task-1", "no-worktree": true })
  })

  it("does not repeat a cut-off writing step that had already committed", async () => {
    const id = await world.run(`${publish("Publish")}return out`)
    const first = await world.turn(1)
    await world.shows(id, (view) => agentSteps(view)[0]?.status === "running")
    const head = world.commit(first.taskId)
    await world.workflows.stop(id)
    await world.reaches(id, "stopped")
    await world.workflows.resume(id, { script: `${publish("Publish more")}return out` })
    expect((await world.reaches(id, "paused")).reason).toContain(head)
    expect(world.turns).toHaveLength(1)
  })

  it("after a lost report, shows what is in the worktree and takes a late report instead of sending again", async () => {
    const id = await world.run(`${publish("Open a PR")}return out`)
    const only = await world.turn(1)
    const head = world.commit(only.taskId)
    await world.loseReport(only)
    expect((await world.reaches(id, "paused")).reason).toContain(head)
    await world.reply(only, { summary: "PR 12" })
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "done")).result).toBe("PR 12")
    expect(world.turns).toHaveLength(1)
  })

  it("does not write to a session again when its worktree changed after the pause", async () => {
    const id = await world.run(`${publish("Open a PR")}return out`)
    const only = await world.turn(1)
    await world.shows(id, (view) => agentSteps(view)[0]?.status === "running")
    world.commit(only.taskId)
    await world.loseReport(only)
    await world.reaches(id, "paused")
    const later = world.commit(only.taskId)
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "paused")).reason).toContain(later)
    expect(world.turns).toHaveLength(1)
    await world.workflows.resume(id, {})
    const again = await world.turn(2)
    expect([again.verb, again.taskId]).toEqual(["send", only.taskId])
  })

  it("holds one step at the agent limit however fast a script asks, and goes on from there", async () => {
    world.limits.agents = 3
    world.answer = () => ({ summary: "ok" })
    const id = await world.run(`
      const all = []
      for (;;) all.push(agent({ engine: "omp" }, { prompt: "Item " + all.length }))
    `)
    const paused = await world.reaches(id, "paused")
    expect(agentSteps(paused).map((step) => step.status)).toEqual(["done", "done", "done", "held"])
    world.limits.agents = 5
    await world.workflows.resume(id, {})
    await world.shows(id, (view) => view.status === "paused" && agentSteps(view).length === 6)
    expect(names().sort()).toEqual(["Item 0", "Item 1", "Item 2", "Item 3", "Item 4"])
  })

  it("pauses at the agent limit even when the script catches the error", async () => {
    world.limits.agents = 1
    world.answer = () => ({ summary: "ok" })
    const id = await world.run(`
      for (const n of [1, 2, 3]) { try { agent({ engine: "omp" }, { prompt: "Item " + n }) } catch {} }
      return "finished anyway"
    `)
    const paused = await world.reaches(id, "paused")
    expect(paused.result).toBeUndefined()
    expect(world.turns).toHaveLength(1)
  })

  it("stops queued steps together with the running one, and resumes both", async () => {
    world.limits.parallel = 1
    const id = await world.run(`
      const both = ["A", "B"].map((name) => agent({ engine: "omp" }, { prompt: name }))
      return [(await wait(both[0])).data, (await wait(both[1])).data]
    `)
    await world.turn(1)
    await world.shows(id, (view) => agentSteps(view).length === 2)
    await world.workflows.stop(id)
    const stopped = await world.reaches(id, "stopped")
    expect(agentSteps(stopped).map((step) => step.status)).toEqual(["stopped", "stopped"])
    expect(world.turns).toHaveLength(1)
    world.answer = (turn) => ({ summary: turn.verb })
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "done")).result).toEqual(["send", "add"])
  })
})
