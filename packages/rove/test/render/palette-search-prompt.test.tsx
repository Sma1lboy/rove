/** @jsxImportSource @opentui/react */
import { afterAll, beforeAll, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import {
  antigravityMetadataPath,
  antigravityTranscriptPath,
} from "@sma1lboy/rove-core/engine/adapters/antigravity-local/history.ts"
import { useSaid } from "../../src/tui-react/component/palette-search"
import { renderComponent, waitForFrameText } from "./harness"

const AT = "2026-12-06T23:30:00Z"
const home = process.env.HOME

beforeAll(() => {
  process.env.HOME = mkdtempSync(join(tmpdir(), "rove-palette-"))
  const write = (file: string, value: unknown) => {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(value))
  }
  write(antigravityMetadataPath(), {
    conversations: { said: { summary: { UpdatedAt: AT, WorkspaceURIs: ["file:///wt"] } } },
  })
  write(antigravityTranscriptPath("said"), { type: "USER_INPUT", created_at: AT, content: "rename the bridge" })
})
afterAll(() => {
  process.env.HOME = home
})

it("finds a conversation known only by its first message when the task row has no prompt text", async () => {
  const task = { title: "", repo: "/wt", worktreePath: "/wt", createdAt: AT, hasPrompt: true }
  const asked: string[] = []
  const search = {
    orchestrator: {
      listTasks: () => [
        { ...task, id: "agy", vendor: "antigravity" },
        { ...task, id: "claude", vendor: "claude" },
      ],
      rpc: {
        request: async (name: string, { taskId }: { taskId: string }) => {
          if (name === "agentTurn.list") return { turns: [] }
          asked.push(taskId)
          return { task: { prompt: "rename the bridge" } }
        },
      },
    } as never,
    tasks: [],
    openTask: () => {},
    debounceMs: 0,
  }
  function Said() {
    const said = useSaid(search, "bridge")
    return <text>{said.kind === "done" ? `found ${said.result.matches.map((m) => m.taskId).join()}` : said.kind}</text>
  }
  const r = await renderComponent(<Said />, {})
  expect(await waitForFrameText(r.frame, "found")).toContain("found agy")
  expect(asked).toEqual(["agy"])
  r.destroy()
})
