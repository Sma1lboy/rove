import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { type Reply, type Turn, WorkflowWorld, agentSteps, nameOf } from "./workflow-fixtures.ts"

const FINDINGS = `{
  type: "object",
  required: ["items"],
  additionalProperties: false,
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        required: ["file", "size"],
        properties: { file: { type: "string" }, line: { type: ["integer", "null"] }, size: { enum: ["small", "large"] } },
      },
    },
  },
}`

describe("agent(prompt), parallel and pipeline", { timeout: 60_000 }, () => {
  let world: WorkflowWorld

  beforeEach(async () => {
    world = await new WorkflowWorld().open()
  })
  afterEach(() => world.dispose())

  const names = () => world.turns.map(nameOf)
  const find = (name: string): Turn => world.turns.find((turn) => nameOf(turn) === name) as Turn
  const started = async (name: string): Promise<Turn> => {
    await world.until(() => find(name) !== undefined)
    return find(name)
  }
  const answers = (replies: Record<string, Reply>) => {
    world.answer = (turn) => replies[nameOf(turn)] ?? { summary: `did ${nameOf(turn)}` }
  }
  const failed = (summary: string): Reply => ({ outcome: "failed", summary })

  it("gives the text or the checked value, from the caller's engine or a named one, under readable names", async () => {
    const good = { items: [{ file: "a.ts", line: null, size: "small" }] }
    world.answer = (turn) => {
      if (nameOf(turn) === "Sum up") return { summary: "all fine" }
      return { summary: turn.verb === "add" ? '{"items":[{"file":"a.ts","size":"huge"}]}' : JSON.stringify(good) }
    }
    const id = await world.run(`// a note first
      export const meta = { name: "scan", description: "Look for files", phases: ["Look", { title: "Report" }] }
      phase("Look")
      const found = await agent("Find files", { label: "find files", engine: "codex", model: "gpt-x", effort: "low", schema: ${FINDINGS} })
      return { found, text: await agent("Sum up", { phase: "Report", input: found.items }), name: meta.name }
    `)
    const done = await world.reaches(id, "done")
    expect(done.result).toEqual({ found: good, text: "all fine", name: "scan" })
    expect(done).toMatchObject({ name: "scan", phases: [{ title: "Look" }, { title: "Report" }] })
    expect(world.turns.map((turn) => turn.verb)).toEqual(["add", "send", "add"])
    expect(world.turns[1]?.prompt).toContain("result/items/0/size")
    expect(world.turns[0]?.params).toMatchObject({
      command: "codex",
      model: "gpt-x",
      effort: "low",
      title: "Look · find files",
    })
    expect(world.turns[2]?.params).toMatchObject({ command: "claude", title: "Report · Sum up" })
    expect(agentSteps(done)).toMatchObject([
      { label: "find files", phase: "Look", engine: "codex", status: "done" },
      { phase: "Report", engine: "claude", status: "done" },
    ])
  })

  it.each([
    ["an unknown option", `agent("A", { lable: "x" })`, 'no field "lable"'],
    ["an unknown engine setting", `agent("A", { engine: "omp --yolo" })`, "engine id"],
    ["a schema from the network", `agent("A", { schema: { $ref: "https://example.com/x.json" } })`, "$ref"],
    ["a schema keyword Rove does not check", `agent("A", { schema: { type: "string", pattern: "a+" } })`, '"pattern"'],
    [
      "a misspelt keyword deep inside",
      `agent("A", { schema: { type: "array", items: { typ: "string" } } })`,
      "schema.items",
    ],
    ["both kinds of worktree", `agent("A", { tree: "t", isolation: "worktree" })`, "not both"],
    ["a wrong budget", "budget({ agents: 0 })", "budget agents"],
    ["wait without a handle", `wait(agent("A"))`, "only needs await"],
  ])("ends the run on %s, also inside a branch, and says what is wrong", async (_what, call, reason) => {
    world.answer = () => ({ summary: "ok" })
    const id = await world.run(`return await parallel([async () => ${call}])`)
    expect((await world.reaches(id, "failed")).reason).toContain(reason)
  })

  it("keeps the short schema form apart from JSON Schema", async () => {
    world.answer = (turn) => ({ summary: nameOf(turn) === "Text" ? '"plain"' : '{"type":"bug"}' })
    const id = await world.run(`return [
      (await wait(agent({ engine: "omp" }, { prompt: "Old", schema: { type: "string" } }))).data,
      await agent("Short", { schema: { type: "bug|idea" } }),
      await agent("Text", { schema: { type: "string" } }),
    ]`)
    expect((await world.reaches(id, "done")).result).toEqual([{ type: "bug" }, { type: "bug" }, "plain"])
  })

  it("runs different jobs together, keeps their order and phases, and turns only the failed one into null", async () => {
    const id = await world.run(`
      phase("Before")
      const out = await parallel([
        async () => { phase("One"); await agent("A"); return agent("A2") },
        async () => { phase("Two"); return agent("B", { label: "read b" }) },
        () => agent("C"),
        () => { throw new Error("no such file") },
      ])
      return { out, last: await agent("Last") }
    `)
    await world.until(() => world.turns.length === 3)
    await world.reply(find("C"), { summary: "c" })
    await world.reply(find("B"), failed("no network"))
    await world.reply(find("A"), { summary: "a" })
    await world.reply(await started("A2"), { summary: "a2" })
    await world.reply(await started("Last"), { summary: "end" })
    const done = await world.reaches(id, "done")
    expect(done.result).toEqual({ out: ["a2", null, "c", null], last: "end" })
    const step = (label: string) => agentSteps(done).find((one) => one.taskId === find(label).taskId)
    expect(["A", "A2", "B", "C", "Last"].map((name) => step(name)?.phase)).toEqual([
      "One",
      "One",
      "Two",
      "Before",
      "Before",
    ])
    expect(step("B")).toMatchObject({ status: "failed", reason: "reported failed: no network" })
    const logs = done.logs?.join("\n")
    expect(logs).toContain("entry 2 gave null: read b: reported failed: no network")
    expect(logs).toContain("entry 4 gave null: no such file")
  })

  it("moves each pipeline item on without waiting for the slowest, and skips the rest of a failed one", async () => {
    const id = await world.run(`
      return await pipeline(
        ["a", "b", "c"],
        (item) => agent("Read " + item),
        (text, item, i) => agent("Check " + item + " " + i + " " + text),
        (text, item) => item + ":" + text,
      )
    `)
    await world.until(() => world.turns.length === 3)
    await world.reply(find("Read b"), failed("gone"))
    await world.reply(find("Read c"), { summary: "text" })
    await world.reply(await started("Check c 2 text"), { summary: "good" })
    await world.shows(id, (view) => agentSteps(view).filter((step) => step.status === "done").length === 2)
    expect(find("Read a").answered).toBe(false)
    await world.reply(find("Read a"), { summary: "late" })
    await world.reply(await started("Check a 0 late"), { summary: "fine" })
    const done = await world.reaches(id, "done")
    expect(done.result).toEqual(["a:fine", null, "c:good"])
    expect(done.logs?.join("\n")).toContain("item 2, stage 1 gave null")
    expect(names().filter((name) => name.startsWith("Check b"))).toEqual([])
    expect(world.turns).toHaveLength(5)
  })

  it("takes 4096 entries and refuses 4097 before running any", async () => {
    const id = await world.run(`
      let ran = 0
      const count = () => ++ran
      const list = (size) => Array.from({ length: size }, () => count)
      const fits = [(await parallel(list(4096))).length, (await pipeline(list(4096), count)).length]
      const before = ran
      const errors = []
      for (const tooMany of [() => parallel(list(4097)), () => pipeline(list(4097), count)])
        await tooMany().catch((err) => errors.push(err.message.includes("at most 4096")))
      return { fits, errors, ranAfter: ran - before }
    `)
    expect((await world.reaches(id, "done")).result).toEqual({ fits: [4096, 4096], errors: [true, true], ranAfter: 0 })
  })

  it("lets the script take another engine after a failure, and does not try the failed step again later", async () => {
    answers({ Fix: failed("too hard") })
    const script = (end: string) => `
      const fix = (more) => agent("Fix", { tree: "fix", mode: "write", ...more })
      let out
      try { out = await fix() } catch (err) { out = await agent("Take over: " + err.message, { tree: "fix", mode: "write", engine: "codex" }) }
      ${end}
    `
    const id = await world.run(script("return out.missing.field"))
    await world.reaches(id, "failed")
    await world.workflows.resume(id, { script: script("return out") })
    const taken = "Take over: step 1: reported failed: too hard; its worktree: commit abc00000, clean"
    expect((await world.reaches(id, "done")).result).toBe(`did ${taken}`)
    expect(world.turns.map((turn) => turn.engine)).toEqual(["claude", "codex"])
    expect(world.turns[1]?.params).toMatchObject({ parent: "task-1", "no-worktree": true })
  })

  it("tries the step that ended a failed run once more, in its own session", async () => {
    world.answer = (turn) => (turn.verb === "add" && nameOf(turn) === "B" ? failed("no network") : { summary: "ok" })
    const id = await world.run(`return await Promise.all([agent("A"), agent("B"), agent("C")])`)
    expect((await world.reaches(id, "failed")).reason).toContain("no network")
    await world.shows(id, (view) => agentSteps(view).every((step) => step.status !== "running"))
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "done")).result).toEqual(["ok", "ok", "ok"])
    expect(world.turns).toHaveLength(4)
    expect(world.turns[3]).toMatchObject({ verb: "send", taskId: find("B").taskId })
  })

  it("does not run a failure again that parallel already turned into null, whichever branch was slow", async () => {
    const script = (end: string) => `
      const write = (name) => () => agent(name, { isolation: "worktree" })
      const out = await parallel([write("Quick failure"), write("Slow"), write("Slow failure")])
      ${end}
    `
    const id = await world.run(script("return out.missing.field"))
    await world.until(() => world.turns.length === 3)
    await world.reply(find("Quick failure"), failed("one"))
    await world.reply(find("Slow"), { summary: "ok" })
    await world.reply(find("Slow failure"), failed("two"))
    await world.reaches(id, "failed")
    await world.workflows.resume(id, {})
    await world.shows(id, (view) => view.status === "failed" && (view.logs ?? []).length === 2)
    await world.workflows.resume(id, { script: script("return out") })
    expect((await world.reaches(id, "done")).result).toEqual([null, "ok", null])
    expect(world.turns).toHaveLength(3)
  })

  it("tries a failed step again when the script threw its error on as the cause", async () => {
    world.answer = (turn) => (turn.verb === "add" ? failed("no network") : { summary: "ok" })
    const id = await world.run(
      `try { return await agent("A") } catch (cause) { throw new Error("nothing to go on with", { cause }) }`,
    )
    expect((await world.reaches(id, "failed")).reason).toContain("nothing to go on with")
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "done")).result).toBe("ok")
    expect(world.turns.map((turn) => turn.verb)).toEqual(["add", "send"])
  })

  it("reads many comments before meta quickly, and leaves the names of a script without meta alone", async () => {
    const comments = "/* a */ // b\n/***/".repeat(3_000)
    const id = await world.run(`${comments} export const meta = { name: "long" }; return meta.name`)
    expect((await world.reaches(id, "done")).name).toBe("long")
    const plain = await world.run(
      `${comments} const __workflow = 1, meta = 2, pipeline = 3; return [__workflow, meta, pipeline]`,
    )
    expect((await world.reaches(plain, "done")).result).toEqual([1, 2, 3])
  })

  const guarded = (options: string) =>
    `return await parallel([async () => { try { return await agent("A", ${options}) } catch { return "caught" } }])`

  it.each([
    ["a writing step that never reported back", `{ isolation: "worktree" }`, "engine-dead"],
    ["a used-up quota", "{}", "rate-limited"],
    ["a turn the user interrupted", "{}", "interrupted"],
  ] as const)("pauses instead of failing on %s", async (_what, options, cause) => {
    const id = await world.run(guarded(options))
    await world.loseReport(await started("A"), cause)
    expect((await world.reaches(id, "paused")).reason).toContain(cause)
    world.answer = () => ({ summary: "recovered" })
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "done")).result).toEqual(["recovered"])
  })

  it("lets the script handle a reading session that died", async () => {
    const id = await world.run(guarded("{}"))
    await world.loseReport(await started("A"), "engine-dead")
    expect((await world.reaches(id, "done")).result).toEqual(["caught"])
  })

  it("lets the script handle a refused model, but not a start that may have happened", async () => {
    world.beforeAdd = () => {
      throw Object.assign(new Error("no model flag"), { code: "BAD_MODEL" })
    }
    const refused = await world.run(guarded(`{ model: "x" }`))
    expect((await world.reaches(refused, "done")).result).toEqual(["caught"])
    world.beforeAdd = () => {
      throw Object.assign(new Error("connection lost"), { code: "CONNECTION_LOST" })
    }
    const unsure = await world.run(guarded("{}"))
    expect((await world.reaches(unsure, "paused")).reason).toContain("connection lost")
  })

  it("does not give a stopped step to catch, or to a branch as null", async () => {
    const id = await world.run(guarded("{}"))
    await started("A")
    await world.shows(id, (view) => agentSteps(view)[0]?.status === "running")
    await world.workflows.stop(id, agentSteps(await world.workflows.status(id))[0]?.step)
    expect((await world.reaches(id, "paused")).reason).toContain("stopped on request")
  })

  it("pauses at the agent limit inside parallel and goes on after it is raised", async () => {
    world.limits.agents = 2
    answers({})
    const id = await world.run(`return await parallel(["A", "B", "C"].map((name) => () => agent(name)))`)
    expect((await world.reaches(id, "paused")).reason).toContain("workflow.maxAgents")
    world.limits.agents = 5
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "done")).result).toEqual(["did A", "did B", "did C"])
    expect(world.turns).toHaveLength(3)
  })

  it("replays a half-done pipeline after the daemon was killed, with the same nulls and no step twice", async () => {
    world.answer = (turn) => {
      if (nameOf(turn) === "Read b") return failed("gone")
      return nameOf(turn) === "Check a" ? undefined : { summary: `did ${nameOf(turn)}` }
    }
    const id = await world.run(
      `return await pipeline(["a", "b", "c"], (x) => agent("Read " + x), (_, x) => agent("Check " + x))`,
    )
    const open = await started("Check a")
    await world.shows(id, (view) => agentSteps(view).filter((step) => step.status === "done").length === 3)
    await world.restartAsAfterKill()
    await world.reply(open, { summary: "late" })
    expect((await world.reaches(id, "done")).result).toEqual(["late", null, "did Check c"])
    expect(names().sort()).toEqual(["Check a", "Check c", "Read a", "Read b", "Read c"])
  })

  it("keeps finished steps when only labels and phases of an edited script change", async () => {
    answers({})
    const script = (label: string, end: string) => `
      phase("${label}")
      const out = await parallel([() => agent("A", { label: "${label}" }), () => agent("B", { phase: "${label}" })])
      ${end}
    `
    const id = await world.run(script("first", `throw new Error("stop here")`))
    await world.reaches(id, "failed")
    await world.workflows.resume(id, { script: script("second", "return out") })
    const done = await world.reaches(id, "done")
    expect(done.result).toEqual(["did A", "did B"])
    expect(agentSteps(done)).toMatchObject([{ label: "second", phase: "second" }, { phase: "second" }])
    expect(world.turns).toHaveLength(2)
  })
})
