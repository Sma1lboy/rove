/** @jsxImportSource @opentui/react */

import { describe, expect, it } from "bun:test"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { FocusProvider } from "../../src/tui-react/context/focus"
import { type WelcomeEnv, WelcomePane } from "../../src/tui-react/workspace/panes/welcome-pane"
import { ShowWorkspace } from "../../src/tui-react/workspace/show-workspace"
import { act, renderComponent } from "./harness"

const probeWith = (env: WelcomeEnv) => () => Promise.resolve(env)

const flushProbe = () => act(async () => {})

describe("WelcomePane", () => {
  it("teaches the live keys and lists detected engines", async () => {
    const { frame } = await renderComponent(
      <WelcomePane probe={probeWith({ engines: ["claude", "codex"], signedOut: [], git: true })} />,
    )
    await flushProbe()
    const out = await frame()
    expect(out).toContain("Welcome to Rove")
    expect(out).toContain("creates your first session")
    expect(out).toContain("shows every shortcut")
    expect(out).toContain("Managed sessions create isolated worktrees")
    expect(out.replace(/\s+/g, " ")).toContain("Directory and workspace sessions reuse existing files")
    expect(out).toContain("Claude · Codex")
    expect(out).not.toContain("rove doctor")
    expect(out).toContain("docs.rove.run")
  })

  it("draws the striped wordmark only when the pane has room for it", async () => {
    const render = async (size: { width: number; height: number }) => {
      const { frame } = await renderComponent(
        <WelcomePane probe={probeWith({ engines: ["claude"], signedOut: [], git: true })} />,
        size,
      )
      await flushProbe()
      return frame()
    }
    const roomy = await render({ width: 80, height: 40 })
    expect(roomy).toContain("▀▀▀▀▀▀▀▀▀▀▘        ▀▀▀▀▀▀▀")
    expect(roomy).toContain("Welcome to Rove")
    expect(await render({ width: 60, height: 40 })).not.toContain("▀▀▀▀")
    expect(await render({ width: 80, height: 24 })).not.toContain("▀▀▀▀")
  })

  it("teaches the prefix chord for a new task when the sidebar is not focused", async () => {
    const env = probeWith({ engines: ["claude"], signedOut: [], git: true })
    const render = async (initial: "workspace" | "sidebar") => {
      const { frame } = await renderComponent(
        <FocusProvider initial={initial}>
          <WelcomePane probe={env} />
        </FocusProvider>,
        { width: 72, height: 30 },
      )
      await flushProbe()
      const lines = (await frame()).split("\n").map((line) => line.trim())
      return { stepNew: lines.find((line) => line.includes("creates your first session")), lines }
    }
    const workspace = await render("workspace")
    expect(workspace.stepNew).toMatch(/^⌃ A n\s+creates your first session/)
    expect(workspace.lines.some((line) => line.startsWith("F1"))).toBe(true)
    expect(workspace.lines[workspace.lines.findIndex((line) => line.startsWith("Managed sessions")) - 1]).toBe("")
    expect((await render("sidebar")).stepNew).toMatch(/^n\s+creates your first session/)
  })

  it("says installed-but-logged-out rather than a bare ✓", async () => {
    const { frame } = await renderComponent(
      <WelcomePane probe={probeWith({ engines: [], signedOut: ["claude", "codex"], git: true })} />,
    )
    await flushProbe()
    const out = await frame()
    expect(out).toContain("installed but not signed in")
    expect(out).toContain("Claude · Codex")
    expect(out).not.toContain("✓ engines")
    expect(out).not.toContain("no engine CLI found")
    expect(out).toContain("rove doctor")
  })

  it("is honest when the environment is missing pieces", async () => {
    const { frame } = await renderComponent(
      <WelcomePane probe={probeWith({ engines: [], signedOut: [], git: false })} />,
    )
    await flushProbe()
    const out = await frame()
    expect(out).toContain("no engine CLI found")
    expect(out).toContain("git not found on PATH")
    expect(out).toContain("rove doctor")
  })
})

const NOOP = (): void => {}

function fakeOrchestrator(tasks: Task[]): RemoteOrchestrator {
  return {
    tasksSignal: () => createStateCell<Task[]>(tasks),
    transcriptActivityStore: () => createStateCell(null),
    engineTabStatesSignal: () => createStateCell(new Map()),
  } as unknown as RemoteOrchestrator
}

describe("ShowWorkspace empty state", () => {
  it("keeps the select-a-task line while tasks exist", async () => {
    const { frame } = await renderComponent(
      <ShowWorkspace
        task={undefined}
        worktree={null}
        orchestrator={fakeOrchestrator([{ id: "t1" } as unknown as Task])}
        focused={false}
        onRequestFocus={NOOP}
        onEditorTabReady={NOOP}
        onEngineSendReady={NOOP}
        onEnginePasteReady={NOOP}
        onDiffTabReady={NOOP}
        onSpawnChild={NOOP}
        onQuickFork={NOOP}
      />,
    )
    const out = await frame()
    expect(out).toContain("Select a session with a worktree")
    expect(out).not.toContain("Welcome to Rove")
  })
})
