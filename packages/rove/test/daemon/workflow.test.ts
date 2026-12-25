import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { type Turn, WorkflowWorld, agentSteps, nameOf } from "./workflow-fixtures.ts"

const REVIEW_LOOP = `
  const draftWith = (engine, notes) =>
    wait(agent({ engine }, { tree: "draft", mode: "write", prompt: "Write the text", input: { topic: args.topic, notes } }))
  const review = (draft) =>
    wait(agent({ engine: args.reviewer }, { tree: { at: draft.head }, mode: "read", prompt: "Review the text", schema: "review" }))
  let notes = null
  for (let round = 1; round <= 3; round++) {
    phase("Round " + round)
    const draft = await draftWith(args.writer, notes)
    const verdict = (await review(draft)).data
    if (verdict.verdict === "PASS") return { by: args.writer, round }
    notes = verdict.summary
  }
  phase("Takeover")
  const draft = await draftWith(args.reviewer, notes)
  return { by: args.reviewer, head: draft.head, verdict: (await review(draft)).data.verdict }
`
const ARGS = { topic: "tides", writer: "omp", reviewer: "codex" }
const isReview = (turn: Turn): boolean => turn.prompt.startsWith("Review")
const verdict = (value: string, summary: string) => ({ summary: JSON.stringify({ verdict: value, summary }) })

describe("workflow runs", { timeout: 60_000 }, () => {
  let world: WorkflowWorld

  beforeEach(async () => {
    world = await new WorkflowWorld().open()
  })
  afterEach(() => world.dispose())

  it("sends a rejected draft back with the reasons, then lets the reviewer's engine take over in the same tree", async () => {
    let reviews = 0
    world.answer = (turn) => {
      if (!isReview(turn)) return { summary: "written" }
      reviews += 1
      return reviews <= 3 ? verdict("BLOCK", `problem ${reviews}`) : verdict("PASS", "good")
    }
    const id = await world.run(REVIEW_LOOP, ARGS)
    const done = await world.reaches(id, "done")
    expect(done.result).toEqual({ by: "codex", head: "abc00004", verdict: "PASS" })

    const writes = world.turns.filter((turn) => !isReview(turn))
    expect(writes.map((turn) => turn.engine)).toEqual(["omp", "omp", "omp", "codex"])
    expect(writes.slice(1).map((turn) => /problem \d/.exec(turn.prompt)?.[0])).toEqual([
      "problem 1",
      "problem 2",
      "problem 3",
    ])
    expect(writes.slice(1).map((turn) => turn.params["no-worktree"])).toEqual([true, true, true])
    const checked = world.turns.filter(isReview)
    expect(checked.map((turn) => turn.engine)).toEqual(["codex", "codex", "codex", "codex"])
    expect(new Set(world.turns.map((turn) => turn.taskId)).size).toBe(8)
    expect(checked.map((turn) => turn.params["base-branch"])).toEqual(["abc00001", "abc00002", "abc00003", "abc00004"])
    await world.until(() => world.notices.length > 0)
    expect(world.notices).toHaveLength(1)
    expect(world.notices[0]).toContain('"verdict": "PASS"')
  })

  it("asks once for a fixed report when the JSON is unusable, without counting it as a rejection", async () => {
    world.answer = (turn) => {
      if (turn.engine === "omp") return { summary: "written" }
      return turn.verb === "add" ? { summary: "looks fine to me" } : verdict("PASS", "good")
    }
    const id = await world.run(REVIEW_LOOP, ARGS)
    expect((await world.reaches(id, "done")).result).toEqual({ by: "omp", round: 1 })
    expect(world.turns.map((turn) => turn.verb)).toEqual(["add", "add", "send"])
  })

  it("checks an answer against the short schema form and says what is wrong", async () => {
    const good = { kind: "bug", tags: ["a"], note: "n" }
    world.answer = (turn) => ({ summary: JSON.stringify(turn.verb === "add" ? { kind: "other", tags: [1] } : good) })
    const id = await world.run(
      `return (await wait(agent({ engine: "omp" }, { prompt: "Sort", schema: { kind: "bug|idea", tags: ["string"], "note?": "string", by: "string" } }))).data`,
    )
    const paused = await world.reaches(id, "paused")
    expect(world.turns.map((turn) => turn.verb)).toEqual(["add", "send"])
    for (const part of ["result/kind", "result/tags/0", '"by"']) expect(world.turns[1]?.prompt).toContain(part)
    expect(paused.reason).toContain('"by"')
    expect(paused.reason).not.toContain("note")
    world.answer = () => ({ summary: JSON.stringify({ kind: "idea", tags: [], by: "me" }) })
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "done")).result).toEqual({ kind: "idea", tags: [], by: "me" })
  })

  it("sends the end message again after a lost connection, but not when it may already be there", async () => {
    world.failNotice = "CONNECTION_LOST"
    await world.reaches(await world.run("return 1"), "done")
    await world.until(() => world.notices.length >= 2)
    world.failNotice = "TYPED_NOT_SENT"
    const tried = world.notices.length
    await world.until(() => !world.workflows.isActive())
    expect(world.notices).toHaveLength(tried + 1)
  })

  it("does not accept a writing step while its worktree has uncommitted changes", async () => {
    world.dirty.add("task-1")
    world.answer = (turn) => {
      if (turn.verb === "send") world.dirty.clear()
      return { summary: turn.verb }
    }
    const id = await world.run(
      `return (await wait(agent({ engine: "omp" }, { tree: "t", mode: "write", prompt: "Write" }))).data`,
    )
    expect((await world.reaches(id, "done")).result).toBe("send")
    expect(world.turns[1]?.prompt).toContain("uncommitted changes")
  })

  it("pauses with the reason when a session fails, and continues in that session on resume", async () => {
    world.answer = (turn) =>
      turn.verb === "add" ? { outcome: "failed", summary: "no network" } : { summary: "recovered" }
    const id = await world.run(`return (await wait(agent({ engine: "omp" }, { prompt: "Fetch it" }))).data`)
    expect((await world.reaches(id, "paused")).reason).toContain("no network")
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "done")).result).toBe("recovered")
    expect(new Set(world.turns.map((turn) => turn.taskId)).size).toBe(1)
  })

  it("waits when the machine is out of engine slots, then starts the session once", async () => {
    let refused = 0
    world.beforeAdd = () => {
      if (refused++ < 2) throw Object.assign(new Error("no slot"), { code: "ENGINE_LIMIT" })
    }
    world.answer = () => ({ summary: "ok" })
    const id = await world.run(`return (await wait(agent({ engine: "omp" }, { prompt: "Work" }))).data`)
    expect((await world.reaches(id, "done")).result).toBe("ok")
    expect(world.turns).toHaveLength(1)
  })

  it("does not start a second session on another machine when the first start is uncertain", async () => {
    let tries = 0
    world.beforeAdd = () => {
      tries += 1
      throw Object.assign(new Error("connection lost"), { code: "CONNECTION_LOST" })
    }
    const id = await world.run(`await wait(agent({ engine: "omp", machine: "far" }, { prompt: "Publish" }))`)
    expect((await world.reaches(id, "paused")).reason).toContain("connection lost")
    expect(tries).toBe(1)
  })

  it("keeps the order of items and never runs more than the limit at once", async () => {
    world.limits.parallel = 2
    let peak = 0
    world.answer = () => {
      peak = Math.max(peak, world.unanswered().length)
      return undefined
    }
    const id = await world.run(
      `return await parallel(["a", "b", "c", "d"], async (name) =>
        (await wait(agent({ engine: "omp" }, { prompt: "Do " + name }))).data)`,
    )
    for (let left = 4; left > 0; left--) {
      const together = Math.min(2, left)
      await world.until(() => world.unanswered().length === together)
      const last = world.unanswered().at(-1) as Turn
      await world.reply(last, { summary: last.prompt.slice(3, 4) })
    }
    expect((await world.reaches(id, "done")).result).toEqual(["a", "b", "c", "d"])
    expect(peak).toBe(2)
  })

  it("lets a script lower the limits but not raise them", async () => {
    world.limits.parallel = 3
    const id = await world.run("return [budget({ parallel: 50, agents: 5 }), budget({ parallel: 2, agents: 9 })]")
    expect((await world.reaches(id, "done")).result).toEqual([
      { parallel: 3, agents: 5 },
      { parallel: 2, agents: 5 },
    ])
  })

  it("takes 4096 items or pipe functions and refuses 4097 before running any", async () => {
    const id = await world.run(`
      let ran = 0
      const count = (n) => { ran++; return n + 1 }
      const list = (size) => Array.from({ length: size }, () => 0)
      const fits = [(await parallel(list(4096), count)).length, await pipe(0, list(4096).map(() => count))]
      const before = ran
      const errors = []
      for (const tooMany of [() => parallel(list(4097), count), () => pipe(0, list(4097).map(() => count))])
        await tooMany().catch((err) => errors.push(err.message))
      return { fits, errors, ranAfter: ran - before }
    `)
    const { result } = await world.reaches(id, "done")
    expect(result).toMatchObject({ fits: [4096, 4096], ranAfter: 0 })
    expect((result as { errors: string[] }).errors.every((text) => text.includes("at most 4096"))).toBe(true)
    expect((result as { errors: string[] }).errors).toHaveLength(2)
  })

  it("pauses at the agent limit and finishes after it is raised, without repeating finished steps", async () => {
    world.limits.agents = 2
    world.answer = (turn) => ({ summary: turn.prompt.slice(0, 6) })
    const id = await world.run(`
      const out = []
      for (const n of [1, 2, 3]) out.push((await wait(agent({ engine: "omp" }, { prompt: "Part " + n }))).data)
      return out
    `)
    const paused = await world.reaches(id, "paused")
    expect(paused.reason).toContain("workflow.maxAgents")
    expect(agentSteps(paused).map((step) => step.status)).toEqual(["done", "done", "held"])
    world.limits.agents = 10
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "done")).result).toEqual(["Part 1", "Part 2", "Part 3"])
    expect(world.turns).toHaveLength(3)
  })

  it("reruns an edited script from the first changed step and keeps the old records", async () => {
    world.answer = (turn) => ({ summary: nameOf(turn) })
    const script = (second: string, end: string) => `
      const step = async (prompt) => (await wait(agent({ engine: "omp" }, { prompt }))).data
      const out = [await step("first"), await step("${second}"), await step("third")]
      ${end}
    `
    const id = await world.run(script("second", `throw new Error("stop here")`))
    expect((await world.reaches(id, "failed")).reason).toContain("stop here")
    await world.workflows.resume(id, { script: script("changed", "return out") })
    const done = await world.reaches(id, "done")
    expect(done.result).toEqual(["first", "changed", "third"])
    expect(world.turns.map(nameOf)).toEqual(["first", "second", "third", "changed", "third"])
    expect(agentSteps(done).filter((step) => step.superseded)).toHaveLength(2)
    expect(world.turns[3]?.prompt).toContain(world.turns[1]?.taskId)
  })

  it("stops the whole run and its sessions, tells nobody, and resumes in the same session", async () => {
    const id = await world.run(`return (await wait(agent({ engine: "omp" }, { prompt: "Long work" }))).data`)
    const first = await world.turn(1)
    await world.workflows.stop(id)
    await world.reaches(id, "stopped")
    expect(world.stoppedEngines).toEqual([first.taskId])
    expect(world.notices).toEqual([])
    await world.workflows.resume(id, {})
    const second = await world.turn(2)
    expect([second.verb, second.taskId]).toEqual(["send", first.taskId])
    expect(second.prompt).toContain("(stopped on request")
    expect(second.prompt).toContain("Long work")
    await world.reply(second, { summary: "finished" })
    expect((await world.reaches(id, "done")).result).toBe("finished")
  })

  it("stops one step while the others go on", async () => {
    const id = await world.run(
      `return await parallel(["a", "b"], (name) => wait(agent({ engine: "omp" }, { prompt: name })))`,
    )
    const second = await world.turn(2)
    const [first] = agentSteps(await world.workflows.status(id))
    await world.workflows.stop(id, first?.step)
    await world.reply(second, { summary: "fine" })
    const paused = await world.reaches(id, "paused")
    expect(agentSteps(paused).map((step) => step.status)).toEqual(["stopped", "done"])
    expect(world.stoppedEngines).toEqual([world.turns[0]?.taskId])
  })

  it("returns a person's answer to ask() without pasting it into the calling session", async () => {
    const id = await world.run(`return await ask("Ship it?", ["Yes", "Not yet"])`)
    await world.until(() => world.gates.list().length === 1)
    const [gate] = world.gates.list()
    expect(gate).toMatchObject({ taskId: "caller", question: "Ship it?" })
    await world.gates.answer(gate?.id ?? "", { option: gate?.options[1]?.key, by: "cli" })
    expect((await world.reaches(id, "done")).result).toBe("Not yet")
    expect(world.gates.undeliveredFor("caller", "tab-1")).toEqual([])
  })
})
