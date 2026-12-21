/** @jsxImportSource @opentui/react */

import { describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { resetPrefixState } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { PREFIX_GUIDE_DELAY_MS } from "@sma1lboy/rove-client/keys/prefix-hud.ts"
import { PREFIX_TAP_PRESENTATION_KEY } from "@sma1lboy/rove-client/keys/prefix-tap-presentation.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { useEffect } from "react"
import { StatusKeyHintBar } from "../../src/tui-react/component/keyboard-hints"
import { PrefixHud } from "../../src/tui-react/component/prefix-hud"
import { useFocus } from "../../src/tui-react/context/focus"
import { useKV } from "../../src/tui-react/context/kv"
import { useBindings } from "../../src/tui-react/lib/keymap"
import { type OnboardingChoices, WelcomeDialogView } from "../../src/tui-react/onboarding/host"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { useWorkspaceKeybindings } from "../../src/tui-react/workspace/host-keybindings"
import type { HostPagesState } from "../../src/tui-react/workspace/host-pages"
import { WorkspaceFrame } from "../../src/tui-react/workspace/panes/host-footer"
import { KEY_HINTS_ENABLED_KEY } from "../../src/tui/lib/keyboard-hints"
import {
  act,
  installAdvanceablePrefixHudClock,
  isolateHome,
  renderComponent,
  settle,
  waitForFrameText,
} from "./harness"

const NOOP = (): void => {}

const CLOSED_PAGES: HostPagesState = {
  nav: "terminal",
  setNav: NOOP,
  goToNav: NOOP,
  settingsOpen: false,
  openSettings: NOOP,
  closeSettings: NOOP,
  worktreesOpen: false,
  openWorktrees: NOOP,
  closeWorktrees: NOOP,
  updateOpen: false,
  openUpdate: NOOP,
  closeUpdate: NOOP,
  openPage: NOOP,
  closePage: NOOP,
  whatsNewFrom: null,
  closeWhatsNew: NOOP,
  welcome: null,
  closeWelcome: NOOP,
}

function fakeOrchestrator(): RemoteOrchestrator {
  const cell = createStateCell(null)
  return {
    usageSnapshotSignal: () => cell,
    contextUsageSignal: () => createStateCell(null),
  } as unknown as RemoteOrchestrator
}

function locate(frameText: string, needle: string): { x: number; y: number } {
  const lines = frameText.split("\n")
  for (let y = 0; y < lines.length; y++) {
    const x = lines[y]?.indexOf(needle) ?? -1
    if (x >= 0) return { x, y }
  }
  throw new Error(`not on screen: ${needle}`)
}

function WorkspaceDriver(props: { children?: React.ReactNode; onToggleFiles?: () => void }) {
  const focus = useFocus()
  const dialog = useDialog()
  useWorkspaceKeybindings({
    focus,
    dialog,
    pages: CLOSED_PAGES,
    filesPaneVisible: true,
    searchActive: false,
    selectedId: null,
    cursorTaskId: () => null,
    openTaskWorktree: NOOP,
    createTask: NOOP,
    renameBranch: NOOP,
    cycleVendor: NOOP,
    toggleFiles: props.onToggleFiles ?? NOOP,
    jumpToNextAttention: NOOP,
    backToPreviousTask: NOOP,
    openInbox: NOOP,
    enterMoveMode: NOOP,
    createPR: NOOP,
    createPRFor: NOOP,
    fixChecksFor: () => {},
    syncBaseFor: () => {},
    toggleSortMode: NOOP,
  })
  return <>{props.children}</>
}

function TerminalPassthroughDriver(props: { children?: React.ReactNode }) {
  const focus = useFocus()
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once focus seed for the scenario.
  useEffect(() => focus.setFocused("workspace"), [])
  useBindings(() => ({
    enabled: focus.focused === "workspace",
    bindings: [{ key: "ctrl+a", cmd: NOOP, passthrough: true }],
  }))
  return <>{props.children}</>
}

function KvSeed(props: { entries: readonly [string, unknown][]; children?: React.ReactNode }) {
  const kv = useKV()
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once KV seed for the scenario.
  useEffect(() => {
    for (const [key, value] of props.entries) kv.set(key, value)
  }, [])
  return <>{props.children}</>
}

isolateHome()

function withTempKvHome(): void {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-hints-"))
}

function withGuideKvHome(): void {
  const home = mkdtempSync(join(tmpdir(), "rove-hints-guide-"))
  const configDir = join(home, ".config", "rove")
  mkdirSync(configDir, { recursive: true })
  writeFileSync(join(configDir, "state.json"), JSON.stringify({ [PREFIX_TAP_PRESENTATION_KEY]: "guide" }))
  process.env.ROVE_HOME_DIR = home
}

const GUIDE_FRAME_TIMEOUT_MS = 2_000

async function waitForGuideText(
  clock: { advance(ms: number): void },
  frame: () => Promise<string>,
  text: string,
): Promise<string> {
  act(() => clock.advance(PREFIX_GUIDE_DELAY_MS))
  return waitForFrameText(frame, text, { timeoutMs: GUIDE_FRAME_TIMEOUT_MS })
}

describe("StatusKeyHintBar", () => {
  it("keeps the prefix command layer visible inside the terminal", async () => {
    const settingsOpened: true[] = []
    const { frame } = await renderComponent(
      <WorkspaceDriver>
        <TerminalPassthroughDriver>
          <StatusKeyHintBar onOpenSettings={() => settingsOpened.push(true)} />
        </TerminalPassthroughDriver>
      </WorkspaceDriver>,
      { providers: { focus: true, dialog: true } },
    )
    await settle()
    const text = await frame()
    expect(text).toContain("⌃ A commands")
    expect(text).toContain("F1 help")
    expect(text).toContain("[settings]")
    expect(text).not.toContain("⌃ Q sidebar")
  })

  it("opens and dispatches the command layer with ctrl+a inside the terminal", async () => {
    withGuideKvHome()
    let filesToggles = 0
    const { frame, mockInput } = await renderComponent(
      <WorkspaceFrame orchestrator={fakeOrchestrator()} onOpenSettings={NOOP}>
        <WorkspaceDriver onToggleFiles={() => filesToggles++}>
          <TerminalPassthroughDriver>
            <PrefixHud left={1} width={24} />
          </TerminalPassthroughDriver>
        </WorkspaceDriver>
      </WorkspaceFrame>,
      { width: 110, height: 30, providers: { kv: true, focus: true, dialog: true } },
    )
    await settle()

    const clock = installAdvanceablePrefixHudClock()
    act(() => mockInput.pressKey("a", { ctrl: true }))
    expect(await waitForGuideText(clock, frame, "more Rove commands")).toContain("more Rove commands")

    act(() => mockInput.pressKey("z"))
    await settle()
    expect(filesToggles).toBe(1)
    act(() => resetPrefixState())
  })

  it("keeps the bar on screen but inert once F1 opens the help modal", async () => {
    let settingsOpens = 0
    const { frame, mockInput, mockMouse } = await renderComponent(
      <WorkspaceFrame orchestrator={fakeOrchestrator()} onOpenSettings={() => settingsOpens++}>
        <WorkspaceDriver />
      </WorkspaceFrame>,
      { width: 110, height: 30, providers: { focus: true, dialog: true } },
    )
    await settle()
    expect(await frame()).toContain("F1 help")

    act(() => mockInput.pressKey("F1"))
    await settle()
    const text = await frame()
    expect(text).toContain("F1 help")
    expect(text).toContain("[settings]")

    const at = locate(text, "[settings]")
    await mockMouse.click(at.x + 1, at.y)
    await settle()
    expect(settingsOpens).toBe(0)
  })

  it("renders nothing when the master toggle is off", async () => {
    withTempKvHome()
    const { frame } = await renderComponent(
      <WorkspaceDriver>
        <KvSeed entries={[[KEY_HINTS_ENABLED_KEY, false]]}>
          <StatusKeyHintBar onOpenSettings={NOOP} />
        </KvSeed>
      </WorkspaceDriver>,
      { providers: { focus: true, dialog: true, kv: true } },
    )
    await settle()
    expect((await frame()).trim()).toBe("")
  })
})

describe("footer hint clicks", () => {
  it("[settings] opens settings from the workspace footer", async () => {
    const settingsOpened: true[] = []
    const { frame, mockMouse } = await renderComponent(
      <WorkspaceFrame orchestrator={fakeOrchestrator()} onOpenSettings={() => settingsOpened.push(true)}>
        <WorkspaceDriver />
      </WorkspaceFrame>,
      { width: 70, height: 10, providers: { focus: true, dialog: true } },
    )
    await settle()
    const spot = locate(await frame(), "[settings]")
    await act(async () => {
      await mockMouse.click(spot.x + 1, spot.y)
    })
    expect(settingsOpened.length).toBe(1)
  })

  it("clicking the help caption opens the F1 reference", async () => {
    const { frame, mockMouse } = await renderComponent(
      <WorkspaceFrame orchestrator={fakeOrchestrator()} onOpenSettings={NOOP}>
        <WorkspaceDriver />
      </WorkspaceFrame>,
      { width: 90, height: 30, providers: { focus: true, dialog: true } },
    )
    await settle()
    const spot = locate(await frame(), "F1 help")
    await act(async () => {
      await mockMouse.click(spot.x + 1, spot.y)
    })
    expect(await waitForFrameText(frame, "Rove — keybindings")).toContain("Rove — keybindings")
  })

  it("clicking the commands caption arms the real prefix and shows the which-key guide", async () => {
    withGuideKvHome()
    const { frame, mockMouse } = await renderComponent(
      <WorkspaceFrame orchestrator={fakeOrchestrator()} onOpenSettings={NOOP}>
        <WorkspaceDriver />
        <PrefixHud left={1} width={24} />
      </WorkspaceFrame>,
      { width: 110, height: 30, providers: { kv: true, focus: true, dialog: true } },
    )
    await settle()
    const clock = installAdvanceablePrefixHudClock()
    const spot = locate(await frame(), "commands")
    await mockMouse.click(spot.x + 1, spot.y)
    expect(await waitForGuideText(clock, frame, "more Rove commands")).toContain("more Rove commands")
    act(() => resetPrefixState())
  })
})

describe("welcome dialog — questions then keyboard basics", () => {
  it("asks the skill question alone when no shell is detected, then shows the keyboard page", async () => {
    const { frame, mockInput } = await renderComponent(
      <WelcomeDialogView
        probe={() => Promise.resolve({ engines: ["codex"], signedOut: [], git: true })}
        shell={null}
        onDone={NOOP}
        installSkill={() => "Installed for Codex"}
      />,
      {
        width: 100,
        height: 24,
      },
    )
    await settle()
    expect(await frame()).toContain("Ready to start a session")
    act(() => mockInput.pressEnter())
    await settle()
    const first = await frame()
    expect(first).toContain("Rove agent skill")
    expect(first).not.toContain("Shell completions")
    act(() => mockInput.pressEnter())
    await settle()
    const text = await frame()
    expect(text).toContain("Keyboard basics")
    expect(text).toContain("j/k moves")
    expect(text).toContain("⌃ A opens the command map")
    expect(text).toContain("full live reference")
    expect(text).toContain("enter finish")
  })

  it("checks the engine before optional completions, and records both answers", async () => {
    const answers: OnboardingChoices[] = []
    const { frame, mockInput } = await renderComponent(
      <WelcomeDialogView
        probe={() => Promise.resolve({ engines: ["codex"], signedOut: [], git: true })}
        shell="zsh"
        onDone={(c) => answers.push(c)}
        installSkill={() => "Installed for Codex"}
      />,
      { width: 100, height: 24 },
    )
    await settle()
    expect(await frame()).toContain("Ready to start a session")
    expect(await frame()).not.toContain("Shell completions for zsh")
    act(() => mockInput.pressEnter())
    await settle()
    expect(await frame()).toContain("Shell completions for zsh")
    act(() => mockInput.pressEnter())
    await settle()
    const second = await frame()
    expect(second).toContain("Rove agent skill")
    expect(second).toContain("Shell completions for zsh")
    act(() => mockInput.pressEnter())
    await settle()
    expect(await frame()).toContain("Keyboard basics")
    expect(await frame()).toContain("Installed for Codex")
    act(() => mockInput.pressEnter())
    await settle()
    expect(answers).toEqual([{ completions: true }])
  })
})
