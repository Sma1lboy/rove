import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DocFollows, followDocs } from "@sma1lboy/rove-daemon/daemon/docs/doc-follows.ts"
import { DocHistory } from "@sma1lboy/rove-daemon/daemon/docs/doc-history.ts"
import { ProjectDocs, docProject } from "@sma1lboy/rove-daemon/daemon/docs/project-docs.ts"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/handlers/handlers.ts"
import { pasteQueued } from "@sma1lboy/rove-daemon/daemon/handlers/session/handlers-queue.ts"
import type { QueuedPrompt } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue.ts"
import { afterEach, beforeEach, expect, it } from "vitest"

const task = { id: "T1", kind: "task", repo: "/no/such/repo", vendor: "opencode", worktreePath: "/w" }
const item = { id: "q-1", at: 1, taskId: "T1", tabId: "tab-1", text: "next" } as unknown as QueuedPrompt
let home: string
let off: () => void
let outcome: string
let pasted: string[]

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-queue-doc-"))
  off = followDocs()
  outcome = "delivered"
  pasted = []
  const folder = new ProjectDocs(home).folder(docProject(task))
  mkdirSync(folder, { recursive: true })
  const history = DocHistory.of(folder)
  const save = (text: string) => {
    writeFileSync(join(folder, "plan.md"), text)
    history.observe({ names: ["plan.md"] })
  }
  save("a\n")
  new DocFollows(folder).follow("plan.md", "T1", "tab-1", "quoted")
  save("b, and longer\n")
})
afterEach(() => {
  off()
  rmSync(home, { recursive: true, force: true })
})

const paste = (text: string, wants: boolean) =>
  pasteQueued(
    {
      daemon: { homeDir: home },
      orch: { getTask: () => task, listTasks: () => [task] },
      activity: { stateOf: () => "idle" },
      deliveries: {},
      runtime: {
        wantsDocNote: () => wants,
        deliverPromptToLiveEngineTabDetailed: async (_target: unknown, said: string) => {
          pasted.push(said)
          return { outcome, tabId: "tab-1" }
        },
      },
    } as unknown as DaemonHandlerContext,
    { ...item, text },
  )

it("a queued message brings the changed documents along, again if it could not be pasted, and only once", async () => {
  outcome = "busy"
  expect(await paste("next", true)).toBe("busy")
  outcome = "delivered"
  await paste("/compact", true)
  await paste("next", false)
  await paste("next", true)
  await paste("later", true)
  expect(pasted.map((said) => said.includes("plan.md"))).toEqual([true, false, false, true, false])
  expect(pasted[3]?.endsWith("\n\nnext")).toBe(true)
})
