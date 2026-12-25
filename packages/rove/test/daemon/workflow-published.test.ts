import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { WorkflowWorld } from "./workflow-fixtures.ts"

const PR = "https://github.com/o/r/pull/12"
const FAIL = `throw new Error("stop here")`
const write = (what: string, tree?: string) =>
  `out.push((await wait(agent({ engine: "omp" }, { mode: "write", prompt: "${what}"${tree ? `, tree: "${tree}"` : ""} }))).data)\n`
const script = (...lines: string[]) => `const out = []\n${lines.join("")}`

describe("an edited step whose earlier version opened a pull request", { timeout: 60_000 }, () => {
  let world: WorkflowWorld

  beforeEach(async () => {
    world = await new WorkflowWorld().open()
    world.answer = () => ({ summary: "ok" })
  })
  afterEach(() => world.dispose())

  const edited = async (before: string, after: string): Promise<string> => {
    const id = await world.run(before + FAIL)
    await world.reaches(id, "failed")
    await world.workflows.resume(id, { script: `${after}return out` })
    return id
  }

  it.each(["open", "merged", "closed"])("shows the %s pull request and starts once after the resume", async (state) => {
    world.prs.set("task-1", [{ name: PR, state }])
    const id = await edited(script(write("Publish")), script(write("Publish better")))
    expect((await world.reaches(id, "paused")).reason).toContain(`${PR} (${state})`)
    expect(world.turns).toHaveLength(1)
    await world.workflows.resume(id, {})
    await world.reaches(id, "done")
    expect(world.turns).toHaveLength(2)
    expect(world.turns[1]?.prompt).toContain(`${PR} (${state})`)
  })

  it("finds a pull request that only the report's evidence names", async () => {
    world.answer = () => ({ summary: "ok", evidence: [`opened ${PR}/files`] })
    const id = await edited(script(write("Publish")), script(write("Publish better")))
    expect((await world.reaches(id, "paused")).reason).toContain(`${PR} (unknown)`)
    expect(world.turns).toHaveLength(1)
  })

  it("finds the pull request on the session that owns a shared worktree, and asks about it once", async () => {
    world.prs.set("task-1", [{ name: PR, state: "open" }])
    const steps = (last: string) => script(write("Draft", "t"), write(last, "t"), write("Tidy", "t"))
    const id = await edited(steps("Publish"), steps("Publish better"))
    expect((await world.reaches(id, "paused")).reason).toContain(PR)
    expect(world.turns).toHaveLength(3)
    await world.workflows.resume(id, {})
    await world.reaches(id, "done")
    expect(world.turns).toHaveLength(5)
  })

  it("asks again when the pull request changed after the pause", async () => {
    world.prs.set("task-1", [{ name: PR, state: "open" }])
    const id = await edited(script(write("Publish")), script(write("Publish better")))
    await world.reaches(id, "paused")
    world.prs.set("task-1", [{ name: PR, state: "merged" }])
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "paused")).reason).toContain(`${PR} (merged)`)
    expect(world.turns).toHaveLength(1)
  })

  it("keeps an unchanged step whose commit was merged, even when its worktree is gone", async () => {
    world.prs.set("task-1", [{ name: PR, state: "merged", headSha: "abc00001" }])
    world.removed.add("task-1")
    const id = await edited(script(write("Publish")), script(write("Prepare"), write("Publish")))
    expect((await world.reaches(id, "paused")).reason).toContain(PR)
    await world.workflows.resume(id, {})
    expect((await world.reaches(id, "done")).result).toEqual(["ok", "ok"])
    expect(world.turns.map((turn) => turn.prompt.split("\n", 1)[0])).toEqual(["Publish", "Prepare"])
  })

  it("goes on without asking when the earlier version only made local commits", async () => {
    const id = await edited(script(write("Draft")), script(write("Draft again")))
    await world.reaches(id, "done")
    expect(world.turns).toHaveLength(2)
  })
})
