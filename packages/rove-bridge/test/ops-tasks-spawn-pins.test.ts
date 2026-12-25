import { expect, test } from "bun:test"
import { REPO, refused, run } from "./task-ops-harness.ts"

test("an agents plan takes a model and an effort per engine, only for engines it names", async () => {
  const plan = { repo: REPO, prompt: "p", agents: "claude:2,codex:1" }
  const { calls } = await run(
    "task.spawn",
    { ...plan, agentModels: { claude: "opus" }, agentEfforts: { claude: "max", codex: "ultra" } },
    { add: { groupId: "G", tasks: [{ taskId: "a" }] } },
  )
  expect(calls.at(-1)).toMatchObject({
    verb: "add",
    argv: expect.arrayContaining(["--agent-models=claude=opus", "--agent-efforts=claude=max,codex=ultra"]),
  })
  await refused("task.spawn", { ...plan, agentEfforts: { gemini: "high" } })
})
