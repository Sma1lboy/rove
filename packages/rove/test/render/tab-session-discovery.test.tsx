/** @jsxImportSource @opentui/react */

import { afterEach, expect, test } from "bun:test"
import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { EngineTab, TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { ReactNode } from "react"
import { type TabLifecycleIO, useTabHydration } from "../../src/tui-react/workspace/tabs/hooks/use-tab-lifecycle"
import { renderComponent } from "./harness"

const SESSION_ID = "session_fb636b17-73fd-45c2-97f4-4bc4f3235bff"

let kimiHome: string | undefined
let worktree: string | undefined
const priorKimiHome = process.env.KIMI_CODE_HOME

afterEach(async () => {
  // biome-ignore lint/performance/noDelete: env cleanup must fully unset when the var was unset before the test (assigning undefined leaves it as the string "undefined").
  if (priorKimiHome === undefined) delete process.env.KIMI_CODE_HOME
  else process.env.KIMI_CODE_HOME = priorKimiHome
  if (kimiHome) await rm(kimiHome, { recursive: true, force: true })
  if (worktree) await rm(worktree, { recursive: true, force: true })
  kimiHome = undefined
  worktree = undefined
})

async function seedKimiSession(): Promise<void> {
  kimiHome = await mkdtemp(path.join(tmpdir(), "rove-kimi-home-"))
  worktree = await mkdtemp(path.join(tmpdir(), "rove-kimi-wt-"))
  const dir = path.join(kimiHome, "sessions", `wd_${SESSION_ID}`)
  await mkdir(path.join(dir, "agents", "main"), { recursive: true })
  await writeFile(path.join(dir, "agents", "main", "wire.jsonl"), '{"type":"protocol-frame"}\n')
  await writeFile(
    path.join(kimiHome, "session_index.jsonl"),
    `${JSON.stringify({ sessionId: SESSION_ID, sessionDir: dir, workDir: worktree })}\n`,
  )
  process.env.KIMI_CODE_HOME = kimiHome
}

async function until(done: () => boolean, ms = 5000): Promise<void> {
  const deadline = Date.now() + ms
  while (!done() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50))
}

function lifecycleIO(state: TabsState, wt: string): TabLifecycleIO & { state: () => TabsState } {
  let current = state
  return {
    stateRef: {
      get current() {
        return current
      },
    },
    propsRef: { current: { vendor: "kimi", worktree: wt } },
    update: (next) => {
      current = next
    },
    state: () => current,
  }
}

async function seedSecondKimiSession(id: string): Promise<void> {
  const dir = path.join(kimiHome as string, "sessions", `wd_${id}`)
  await mkdir(path.join(dir, "agents", "main"), { recursive: true })
  await writeFile(path.join(dir, "agents", "main", "wire.jsonl"), '{"type":"protocol-frame"}\n')
  await appendFile(
    path.join(kimiHome as string, "session_index.jsonl"),
    `${JSON.stringify({ sessionId: id, sessionDir: dir, workDir: worktree })}\n`,
  )
}

test("a rehydrated kimi tab adopts the session its worktree already has", async () => {
  await seedKimiSession()
  const state: TabsState = {
    tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, vendor: "kimi" }],
    activeId: "tab-1",
    nextOrdinal: 2,
  }
  const io = lifecycleIO(state, worktree as string)
  function Probe(): ReactNode {
    useTabHydration(true, io)
    return <text>probe</text>
  }
  await renderComponent(<Probe />)
  await until(() => (io.state().tabs[0] as EngineTab).sessionId != null)

  const tab = io.state().tabs[0] as EngineTab
  expect(tab.sessionId).toBe(SESSION_ID)
  expect(tab.spawned).toBe(true)
})

const SECOND_SESSION_ID = "session_fc747c28-84ge-56d3-a8g5-5cd5g4346cgg"

test("a stale id from another engine does not prevent discovery of the current engine's conversation", async () => {
  await seedKimiSession()
  const io = lifecycleIO(
    {
      tabs: [
        {
          kind: "engine",
          id: "tab-1",
          title: null,
          ordinal: 1,
          vendor: "kimi",
          sessionId: "old-engine-id",
          spawned: true,
        },
      ],
      activeId: "tab-1",
      nextOrdinal: 2,
    },
    worktree as string,
  )
  let hydrating = true
  function Probe(): ReactNode {
    hydrating = useTabHydration(true, io)
    return <text>probe</text>
  }
  await renderComponent(<Probe />)
  await until(() => !hydrating)
  expect(io.state().tabs[0]).toMatchObject({ sessionId: SESSION_ID, spawned: true })
})

test("two rehydrated tabs in one worktree take different sessions", async () => {
  await seedKimiSession()
  await seedSecondKimiSession(SECOND_SESSION_ID)
  const state: TabsState = {
    tabs: [
      { kind: "engine", id: "tab-1", title: null, ordinal: 1, vendor: "kimi" },
      { kind: "engine", id: "tab-2", title: null, ordinal: 2, vendor: "kimi" },
    ],
    activeId: "tab-1",
    nextOrdinal: 3,
  }
  const io = lifecycleIO(state, worktree as string)
  function Probe(): ReactNode {
    useTabHydration(true, io)
    return <text>probe</text>
  }
  await renderComponent(<Probe />)
  await until(() => io.state().tabs.every((t) => (t as EngineTab).sessionId != null))

  const ids = io.state().tabs.map((t) => (t as EngineTab).sessionId)
  expect(ids.filter(Boolean)).toHaveLength(2)
  expect(new Set(ids).size).toBe(2)
})
