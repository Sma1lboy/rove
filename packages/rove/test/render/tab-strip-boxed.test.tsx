/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEFAULT_GLYPHS } from "@sma1lboy/rove-core/lib/pure/display/glyphs.ts"
import { TAB_STRIP_MODE_KEY } from "@sma1lboy/rove-core/state/prefs/tab-strip.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { useState } from "react"
import { useBindings } from "../../src/tui-react/lib/keymap"
import { resetRowStatusForTests } from "../../src/tui-react/workspace/sidebar/row-status-sync"
import { TabStrip } from "../../src/tui-react/workspace/tabs/tab-strip"
import { renderComponent } from "./harness"

process.env.ROVE_HOME_DIR ??= mkdtempSync(join(tmpdir(), "rove-tab-strip-boxed-"))
mkdirSync(join(process.env.ROVE_HOME_DIR, ".config", "rove"), { recursive: true })
writeFileSync(
  join(process.env.ROVE_HOME_DIR, ".config", "rove", "state.json"),
  JSON.stringify({ [TAB_STRIP_MODE_KEY]: "always" }),
)

const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1

function StripDriver(props: { tabs: readonly TerminalTab[]; start: string; width: number }) {
  const [activeId, setActiveId] = useState(props.start)
  const ids = props.tabs.map((tab) => tab.id)
  useBindings(() => ({
    enabled: true,
    bindings: [
      {
        key: "tab",
        cmd: () => setActiveId((cur) => ids[(ids.indexOf(cur) + 1) % ids.length] as string),
      },
    ],
  }))
  return (
    <TabStrip
      taskId="alpha"
      tabs={props.tabs}
      activeId={activeId}
      onSelect={setActiveId}
      vendor="claude"
      liveTitles={new Map()}
      turnVendors={new Map()}
    />
  )
}

async function pressTabs(input: { pressTab: () => void }, frame: () => Promise<string>, count: number) {
  for (let i = 0; i < count; i++) {
    input.pressTab()
    await frame()
  }
}

test("a title wider than the pane is ellipsised inside its own frame", async () => {
  const tabs: readonly TerminalTab[] = [
    {
      kind: "command",
      id: "tab-1",
      title: "a-very-long-shell-name-that-definitely-overflows-this-particular-pane-width-by-a-lot",
      ordinal: 1,
      command: ["zsh"],
    },
  ]
  const { frame } = await renderComponent(
    <TabStrip
      taskId="alpha"
      tabs={tabs}
      activeId="tab-1"
      onSelect={() => {}}
      vendor="claude"
      liveTitles={new Map()}
      turnVendors={new Map()}
    />,
    { width: 72, height: 6, providers: { kv: true } },
  )
  const titleRow = (await frame()).split("\n").find((line) => line.includes("a-very-long-shell")) ?? ""
  expect(titleRow).toContain("…")
  expect(count(titleRow, "│")).toBe(2)
})

test("the scroll window follows key-driven tab switches and keeps the active tab whole", async () => {
  const tabs: readonly TerminalTab[] = Array.from({ length: 8 }, (_, i) => ({
    kind: "engine" as const,
    id: `tab-${i + 1}`,
    title: `workspace-${i + 1}`,
    ordinal: i + 1,
  }))
  const { frame, mockInput } = await renderComponent(<StripDriver tabs={tabs} start="tab-1" width={60} />, {
    width: 60,
    height: 4,
    providers: { kv: true },
  })
  expect(await frame()).toContain("workspace-1")
  await pressTabs(mockInput, frame, 7)
  const atEnd = await frame()
  expect(atEnd).toContain("workspace-8")
  expect(atEnd).not.toContain("workspace-1")
  mockInput.pressTab()
  expect(await frame()).toContain("workspace-1")
})

test("the running chip uses the semantic info color, never the focus accent", async () => {
  const tabs: readonly TerminalTab[] = [
    { kind: "engine", id: "tab-1", title: "one", ordinal: 1 },
    { kind: "engine", id: "tab-2", title: "two", ordinal: 2 },
    { kind: "engine", id: "tab-3", title: "three", ordinal: 3 },
  ]
  const running = { kind: "running", since: 1, state: "running", alive: true, restored: false, tracked: true } as const
  resetRowStatusForTests({
    alpha: { task: { kind: "running", since: 1 }, tabs: { "tab-1": running, "tab-2": running } },
  })
  const { spans } = await renderComponent(
    <TabStrip
      taskId="alpha"
      tabs={tabs}
      activeId="tab-3"
      onSelect={() => {}}
      vendor="claude"
      liveTitles={new Map()}
      turnVendors={new Map()}
    />,
    { width: 100, height: 4, providers: { kv: true } },
  )
  const chips = (await spans()).lines
    .flatMap((line) => line.spans)
    .filter((span) => DEFAULT_GLYPHS.spinner.some((frame) => span.text.includes(frame)))
  const INFO: [number, number, number, number] = [97, 170, 242, 255]
  expect(chips.map((chip) => chip.fg?.toInts())).toEqual([INFO, INFO])
})
