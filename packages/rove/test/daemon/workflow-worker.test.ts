import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { WorkflowWorld } from "./workflow-fixtures.ts"

const AGENT = { engine: "omp", mode: "read", prompt: "Hi" }
const step = (call: unknown, more = {}) => ({ t: "step", key: "1", print: "a".repeat(32), call, ...more })

describe("messages from a workflow script process", { timeout: 60_000 }, () => {
  let world: WorkflowWorld

  beforeEach(async () => {
    world = await new WorkflowWorld().open()
  })
  afterEach(() => world.dispose())

  it.each([
    ["a list", []],
    ["a word", "hello"],
    ["an unknown type", { t: "launch" }],
    ["a second ready", { t: "ready" }],
    ["a log without text", { t: "log", text: 5 }],
    ["limits that are not numbers", { t: "budget", limits: { parallel: null, agents: "many" } }],
    ["a step without a call", { t: "step", key: "1", print: "x" }],
    ["a command line as the engine", step({ kind: "agent", agent: { ...AGENT, engine: "omp --yolo" } })],
    ["a step key that is not a place", step({ kind: "agent", agent: AGENT }, { key: "__proto__" })],
    ["a group that is too large", step({ kind: "group", count: 4097 })],
    ["a clock without a value", { t: "clock", key: "0@0", value: null }],
    ["clock keys that are not a list", { t: "unclock", keys: 7 }],
  ])("ends only that run on %s", async (_what, message) => {
    const other = await world.run(`return (await wait(agent({ engine: "omp" }, { prompt: "Work" }))).data`)
    const turn = await world.turn(1)
    const id = await world.run(`process.send(${JSON.stringify(message)}); await new Promise(() => {})`)
    expect((await world.reaches(id, "failed")).reason).toContain("a message Rove cannot use")
    await world.reply(turn, { summary: "fine" })
    expect((await world.reaches(other, "done")).result).toBe("fine")
    expect(world.turns).toHaveLength(1)
  })

  it("starts the other saved runs when one run file cannot be used", async () => {
    const id = await world.run(`return (await wait(agent({ engine: "omp" }, { prompt: "Work" }))).data`)
    const turn = await world.turn(1)
    writeFileSync(join(world.dir, "runs", "wf-000000000000.json"), "{}")
    await world.restartAsAfterKill()
    await world.reply(turn, { summary: "fine" })
    expect((await world.reaches(id, "done")).result).toBe("fine")
    expect(world.turns).toHaveLength(1)
  })
})
