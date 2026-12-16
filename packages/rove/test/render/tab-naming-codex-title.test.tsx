/** @jsxImportSource @opentui/react */

import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { EngineTab, TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { ReactNode } from "react"
import {
  type TabLifecycleIO,
  useTabHydration,
  useTabNaming,
} from "../../src/tui-react/workspace/tabs/hooks/use-tab-lifecycle"
import { renderComponent } from "./harness"

const THREAD_ID = "01a00ee9-f0e9-7503-a11c-83b4eface0f6"
const FIRST_PROMPT = "make the sidebar scroll"

let codexHome: string | undefined
const priorCodexHome = process.env.CODEX_HOME

afterEach(async () => {
  // biome-ignore lint/performance/noDelete: env cleanup must fully unset when the var was unset before the test (assigning undefined leaves it as the string "undefined").
  if (priorCodexHome === undefined) delete process.env.CODEX_HOME
  else process.env.CODEX_HOME = priorCodexHome
  if (codexHome) await rm(codexHome, { recursive: true, force: true })
  codexHome = undefined
})

async function seedCodexRollout(cwd = "/wt"): Promise<void> {
  codexHome = await mkdtemp(path.join(tmpdir(), "rove-codex-home-"))
  const day = path.join(codexHome, "sessions", "2026", "08", "18")
  await mkdir(day, { recursive: true })
  const lines = [
    JSON.stringify({ type: "session_meta", payload: { id: THREAD_ID, cwd } }),
    JSON.stringify({
      type: "response_item",
      timestamp: "2026-08-18T00:00:01Z",
      payload: { type: "message", role: "user", content: [{ type: "input_text", text: FIRST_PROMPT }] },
    }),
  ]
  await writeFile(path.join(day, `rollout-2026-08-18T00-00-00-${THREAD_ID}.jsonl`), `${lines.join("\n")}\n`)
  process.env.CODEX_HOME = codexHome
}

function lifecycleIO(
  state: TabsState,
  vendor: "claude" | "codex",
  worktree = "/nonexistent-worktree",
): TabLifecycleIO & { state: () => TabsState } {
  let current = state
  return {
    stateRef: {
      get current() {
        return current
      },
    },
    propsRef: { current: { vendor, worktree } },
    update: (next) => {
      current = next
    },
    state: () => current,
  }
}

function engineTab(state: TabsState): EngineTab {
  const tab = state.tabs[0]
  if (!tab || tab.kind !== "engine") throw new Error("expected an engine tab")
  return tab
}

function codexTabs(over: Record<string, unknown> = {}): TabsState {
  return {
    tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, vendor: "codex", ...over } as never],
    activeId: "tab-1",
    nextOrdinal: 2,
  }
}

async function until(done: () => boolean, budgetMs = 12_000): Promise<void> {
  const deadline = Date.now() + budgetMs
  while (!done() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100))
}

function Naming({ io }: { io: TabLifecycleIO }): ReactNode {
  useTabNaming(io)
  return <text>naming</text>
}

test("Windows restart recovers a Codex conversation when the tab still records another engine's id", async () => {
  await seedCodexRollout("C:\\Users\\jackson\\repo")
  const io = lifecycleIO(codexTabs({ sessionId: "stale-claude-id", spawned: true }), "codex", "C:/Users/jackson/repo")
  let hydrating = true
  function Hydrating(): ReactNode {
    hydrating = useTabHydration(true, io)
    return <text>hydrating</text>
  }
  await renderComponent(<Hydrating />)
  await until(() => !hydrating)
  expect(engineTab(io.state())).toMatchObject({ sessionId: THREAD_ID, spawned: true })
})

test("names a codex tab from the thread id in its own OSC title", async () => {
  await seedCodexRollout()
  const io = lifecycleIO(codexTabs({ lastTitle: THREAD_ID }), "codex")
  await renderComponent(<Naming io={io} />)

  await until(() => engineTab(io.state()).autoTitle != null)
  expect(engineTab(io.state()).autoTitle).toBe(FIRST_PROMPT)
  expect(engineTab(io.state()).spawned).toBe(true)
}, 20_000)
