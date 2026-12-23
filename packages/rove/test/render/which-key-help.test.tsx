/** @jsxImportSource @opentui/react */

import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CTRL_HOLD_THRESHOLD_MS } from "@sma1lboy/rove-client/keys/ctrl-hold.ts"
import { bindByIds } from "@sma1lboy/rove-client/keys/keybindings.ts"
import {
  PREFIX_GUIDE_DELAY_MS,
  prefixHudPush,
  prefixHudSetArmed,
  resetPrefixHud,
} from "@sma1lboy/rove-client/keys/prefix-hud.ts"
import { PREFIX_TAP_PRESENTATION_KEY } from "@sma1lboy/rove-client/keys/prefix-tap-presentation.ts"
import { currentLang, setLocaleLang } from "@sma1lboy/rove-core/i18n/index.ts"
import { displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { HelpDialog } from "../../src/tui-react/component/help-dialog"
import { PrefixHud } from "../../src/tui-react/component/prefix-hud"
import { ShortcutRevealProvider } from "../../src/tui-react/component/shortcut-reveal"
import { useFocus } from "../../src/tui-react/context/focus"
import { useBindings } from "../../src/tui-react/lib/keymap"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { useWorkspaceKeybindings } from "../../src/tui-react/workspace/host-keybindings"
import type { HostPagesState } from "../../src/tui-react/workspace/host-pages"
import { act, renderComponent, settle, waitForFrameText } from "./harness"

const NOOP = (): void => {}

async function waitForFrameWithoutText(frame: () => Promise<string>, text: string): Promise<string> {
  const deadline = Date.now() + 3_000
  let current = await frame()
  while (current.includes(text)) {
    if (Date.now() >= deadline) throw new Error(`frame still contained ${JSON.stringify(text)}:\n${current}`)
    await settle(25)
    current = await frame()
  }
  return current
}

function useGuidePreference(): void {
  const home = mkdtempSync(join(tmpdir(), "rove-which-key-"))
  const configDir = join(home, ".config", "rove")
  mkdirSync(configDir, { recursive: true })
  writeFileSync(join(configDir, "state.json"), JSON.stringify({ [PREFIX_TAP_PRESENTATION_KEY]: "guide" }))
  process.env.ROVE_HOME_DIR = home
}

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

function WorkspaceHelpDriver(props: { showDialogTarget?: boolean; showFocusTarget?: boolean } = {}) {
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
    toggleFiles: NOOP,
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
  return (
    <box flexDirection="column">
      <text>workspace base</text>
      {props.showFocusTarget ? (
        <box onMouseUp={() => focus.setFocused("workspace")}>
          <text>focus workspace</text>
        </box>
      ) : null}
      {props.showDialogTarget ? (
        <box onMouseUp={() => HelpDialog.show(dialog, focus.focused)}>
          <text>open modal</text>
        </box>
      ) : null}
    </box>
  )
}

function ProductionDirectGuideDriver() {
  useBindings(() => ({
    bindings: bindByIds({
      "focus.sidebar": NOOP,
      "chat.tab.new": NOOP,
      "chat.tab.close": NOOP,
      "chat.tab.cycle-next": NOOP,
      "chat.tab.cycle-prev": NOOP,
      "workspace.split.right": NOOP,
      "workspace.split.down": NOOP,
      "terminal.scroll-up": NOOP,
      "terminal.scroll-down": NOOP,
      "kanban.open": NOOP,
    }),
  }))
  return (
    <>
      <text>production direct guide</text>
      <PrefixHud left={1} width={22} />
    </>
  )
}

function locate(frame: string, needle: string): { x: number; y: number } {
  const rows = frame.split("\n")
  const y = rows.findIndex((row) => row.includes(needle))
  if (y < 0) throw new Error(`missing ${needle}`)
  return { x: rows[y]?.indexOf(needle) ?? 0, y }
}

const priorHome = process.env.ROVE_HOME_DIR
afterEach(() => {
  act(() => resetPrefixHud())
  if (priorHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = priorHome
})

describe("F1 keyboard reference", () => {
  it("opens from the workspace stack and leads with focus-aware grammar", async () => {
    const { frame, mockInput } = await renderComponent(<WorkspaceHelpDriver />, {
      width: 110,
      height: 36,
      providers: { focus: true, dialog: true },
    })

    act(() => mockInput.pressKey("F1"))
    const text = await waitForFrameText(frame, "Rove — keybindings")
    expect(text).toContain("Focused: Sidebar")
    expect(text).toContain("ONE PRESS")
    expect(text).toContain("AFTER PREFIX")
  })
})

describe("which-key prefix guide", () => {
  it("stays compact for a fast sequence", async () => {
    useGuidePreference()
    prefixHudSetArmed(true, [{ stroke: "f", action: "chat.fork.new" }], Date.now() + 10_000)
    const { frame } = await renderComponent(
      <ShortcutRevealProvider>
        <PrefixHud left={1} width={22} />
      </ShortcutRevealProvider>,
      { width: 80, height: 24, providers: { kv: true } },
    )
    const text = await frame()
    expect(text).toContain("ctrl+a ⋯")
    expect(text).not.toContain("more Rove commands")
  })

  it("expands reachable commands after the learner delay", async () => {
    useGuidePreference()
    prefixHudSetArmed(
      true,
      [
        { stroke: "f", action: "chat.fork.new" },
        { stroke: "p", action: "files.createPR" },
        { stroke: "P", action: "files.createPR" },
        { stroke: "1", action: "kanban.open" },
        { stroke: ",", action: "settings.open.sidebar" },
      ],
      Date.now() - PREFIX_GUIDE_DELAY_MS,
    )
    const { frame } = await renderComponent(
      <ShortcutRevealProvider>
        <PrefixHud left={1} width={22} />
      </ShortcutRevealProvider>,
      { width: 160, height: 30, providers: { kv: true } },
    )
    const text = await frame()
    const title = locate(text, "ctrl+a — more Rove commands")
    expect(title.x).toBeLessThan(6)
    expect(title.y).toBeGreaterThan(15)
    expect(text).toContain("Views")
    expect(text).toContain("Sessions")
    expect(text).toContain("Tools")
    expect(text).toContain("p/P")
    expect(text).toContain("Ask the agent to create a PR from this session")
  })

  it("opens from a bare ctrl press and closes on its release event", async () => {
    const { frame, mockInput } = await renderComponent(
      <>
        <WorkspaceHelpDriver />
        <PrefixHud left={1} width={22} />
      </>,
      { width: 110, height: 30, providers: { focus: true, dialog: true } },
    )

    act(() => mockInput.pressKey("\x1b[57442;5u"))
    const held = await waitForFrameText(frame, "Hold ctrl — Rove shortcuts", {
      timeoutMs: CTRL_HOLD_THRESHOLD_MS + 5_000,
    })
    expect(held).toContain("More commands (prefix)")
    expect(held).not.toContain("f1")

    act(() => mockInput.pressKey("\x1b[57442;1:3u"))
    expect(await waitForFrameWithoutText(frame, "Hold ctrl — Rove shortcuts")).not.toContain(
      "Hold ctrl — Rove shortcuts",
    )
  })

  it("closes the direct guide after mouse focus changes reachability", async () => {
    const { frame, mockInput, mockMouse } = await renderComponent(
      <>
        <WorkspaceHelpDriver showFocusTarget />
        <PrefixHud left={1} width={22} />
      </>,
      { width: 110, height: 30, providers: { focus: true, dialog: true } },
    )

    act(() => mockInput.pressKey("\x1b[57442;5u"))
    const held = await waitForFrameText(frame, "Hold ctrl — Rove shortcuts", {
      timeoutMs: CTRL_HOLD_THRESHOLD_MS + 5_000,
    })
    expect(held).not.toContain("Back to sidebar")

    const target = locate(held, "focus workspace")
    await mockMouse.click(target.x + 1, target.y)
    expect(await waitForFrameWithoutText(frame, "Hold ctrl — Rove shortcuts")).not.toContain(
      "Hold ctrl — Rove shortcuts",
    )
  })

  it("closes the direct guide when a mouse action opens a modal", async () => {
    const { frame, mockInput, mockMouse } = await renderComponent(
      <>
        <WorkspaceHelpDriver showDialogTarget />
        <PrefixHud left={1} width={22} />
      </>,
      { width: 110, height: 30, providers: { focus: true, dialog: true } },
    )

    act(() => mockInput.pressKey("\x1b[57442;5u"))
    const held = await waitForFrameText(frame, "Hold ctrl — Rove shortcuts", {
      timeoutMs: CTRL_HOLD_THRESHOLD_MS + 5_000,
    })

    const target = locate(held, "open modal")
    await mockMouse.click(target.x + 1, target.y)
    expect(await waitForFrameWithoutText(frame, "Hold ctrl — Rove shortcuts")).not.toContain(
      "Hold ctrl — Rove shortcuts",
    )
  })

  it.each([
    { width: 60, height: 20 },
    { width: 50, height: 20 },
  ])("bounds the production direct guide at $width×$height", async ({ width, height }) => {
    const { frame, mockInput } = await renderComponent(<ProductionDirectGuideDriver />, { width, height })

    act(() => mockInput.pressKey("\x1b[57442;5u"))
    const held = await waitForFrameText(frame, "Hold ctrl", {
      timeoutMs: CTRL_HOLD_THRESHOLD_MS + 5_000,
    })
    expect(held).toContain("F1 for all shortcuts")
    const rows = held.split("\n")
    const overflowRow = rows.findIndex((row) => row.includes("F1 for all shortcuts"))
    const bottomBorderRow = rows.findIndex((row) => row.includes("╰"))
    expect(bottomBorderRow).toBeGreaterThan(overflowRow)
    expect(bottomBorderRow).toBeLessThan(height)
  })

  it.each([
    { width: 120, height: 30 },
    { width: 60, height: 20 },
  ])("keeps its title, F1 line and frame on screen under a banner at $width by $height", async ({ width, height }) => {
    const { frame, mockInput } = await renderComponent(
      <box flexDirection="column" flexGrow={1}>
        <text height={3} flexShrink={0}>
          banner
        </text>
        <box flexGrow={1} minHeight={0} overflow="hidden">
          <ProductionDirectGuideDriver />
        </box>
      </box>,
      { width, height },
    )
    act(() => mockInput.pressKey("\x1b[57442;5u"))
    const held = await waitForFrameText(frame, "Hold ctrl", { timeoutMs: CTRL_HOLD_THRESHOLD_MS + 5_000 })
    expect(held).toContain("╰")
    if (height === 20) expect(held).toContain("F1 for all shortcuts")
  })
})

describe("the resolved-action feed against a CELL budget", () => {
  const HUD_WIDTH = 28

  let restore = currentLang()
  beforeEach(() => {
    restore = currentLang()
    act(() => resetPrefixHud())
  })
  afterEach(() => {
    setLocaleLang(restore)
    act(() => resetPrefixHud())
  })

  async function feedRow(lang: "en" | "zh"): Promise<string> {
    setLocaleLang(lang)
    prefixHudPush({ prefixKey: "ctrl+a", stroke: "2", action: "automations.open", at: Date.now() })
    const { frame } = await renderComponent(<PrefixHud left={1} width={HUD_WIDTH} />, { width: 80, height: 24 })
    const row = (await frame()).split("\n").find((line) => line.includes("ctrl+a + 2"))
    if (row === undefined) throw new Error("no HUD row rendered")
    return row
  }

  it("clips a Chinese label with an ellipsis inside its cell budget", async () => {
    const row = await feedRow("zh")
    expect(row.indexOf("ctrl+a")).toBe(2)
    expect(row).toContain("打开例行任务…")
    expect(row).not.toContain("定时任务）")
    expect(displayWidth(row.trim())).toBeLessThanOrEqual(HUD_WIDTH - 2)
  })
})
