/** @jsxImportSource @opentui/react */

import { afterAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { SIDEBAR_ROWS_KEY } from "@sma1lboy/rove-core/state/sidebar/sidebar-rows.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { type KVContext, useKV } from "../../src/tui-react/context/kv"
import { SidebarTree } from "../../src/tui-react/panes/sidebar/SidebarTree"
import { act, renderComponent, waitForFrameText } from "./harness"

const savedHome = process.env.ROVE_HOME_DIR
afterAll(() => {
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
})

function task(id: string, title: string): Task {
  const at = new Date(Date.now() - 3 * 60_000).toISOString()
  return {
    id: toTaskId(id),
    title,
    repo: "/repos/rove",
    branch: `feat/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    vendor: "claude",
    createdAt: at,
    updatedAt: at,
  }
}

let kv: KVContext | undefined
function Driver(props: { tasks: readonly Task[] }) {
  kv = useKV()
  return <SidebarTree tasks={props.tasks} selectedId={null} onSelect={() => {}} focused={true} width={40} />
}

test("two-line rows put engine · activity · age under the title with a blank line between, and the setting restores one line", async () => {
  const home = mkdtempSync(join(tmpdir(), "rove-two-line-rows-"))
  process.env.ROVE_HOME_DIR = home
  mkdirSync(join(home, ".config", "rove"), { recursive: true })
  writeFileSync(join(home, ".config", "rove", "state.json"), "{}")
  const { frame } = await renderComponent(
    <Driver tasks={[task("a", "first session"), task("b", "second session")]} />,
    {
      width: 40,
      height: 24,
      providers: { kv: true },
    },
  )
  const caption = `${engineEntry("claude").displayName} · idle · 3m`
  const lines = (await waitForFrameText(frame, caption)).split("\n")
  const first = lines.findIndex((line) => line.includes("first session"))
  const second = lines.findIndex((line) => line.includes("second session"))
  expect(lines[first + 1]).toContain(caption)
  expect(lines[first + 1]?.indexOf(caption)).toBe(lines[first]?.indexOf("first session"))
  expect(lines[first + 2]?.trim()).toBe("")
  expect(second).toBe(first + 3)

  act(() => kv?.set(SIDEBAR_ROWS_KEY, "single"))
  const single = (await waitForFrameText(frame, "second session")).split("\n")
  const top = single.findIndex((line) => line.includes("first session"))
  expect(single[top + 1]).toContain("second session")
  expect(single.join("\n")).not.toContain(caption)
})
