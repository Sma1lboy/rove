/** @jsxImportSource @opentui/react */

import { afterAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEFAULT_GLYPHS } from "@sma1lboy/rove-core/lib/pure/display/glyphs.ts"
import { TAB_STRIP_MODE_KEY } from "@sma1lboy/rove-core/state/prefs/tab-strip.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { resetRowStatusForTests } from "../../src/tui-react/workspace/sidebar/row-status-sync"
import { TabStrip } from "../../src/tui-react/workspace/tabs/tab-strip"
import { renderComponent } from "./harness"

const priorHome = process.env.ROVE_HOME_DIR
afterAll(() => {
  if (priorHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = priorHome
})

function homeWithMode(mode: "always" | "never"): void {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-tab-strip-"))
  mkdirSync(join(process.env.ROVE_HOME_DIR, ".config", "rove"), { recursive: true })
  writeFileSync(
    join(process.env.ROVE_HOME_DIR, ".config", "rove", "state.json"),
    JSON.stringify({ [TAB_STRIP_MODE_KEY]: mode }),
  )
}

const TABS: readonly TerminalTab[] = [
  { kind: "engine", id: "tab-1", title: null, ordinal: 1 },
  { kind: "engine", id: "tab-2", title: "a much longer engine tab title than fits", ordinal: 2 },
  { kind: "engine", id: "tab-3", title: null, ordinal: 3 },
]

const SESSION = { alive: true, restored: false, tracked: true } as const

function seedStatus(): void {
  resetRowStatusForTests({
    alpha: {
      task: { kind: "attention", reason: "error", since: 1 },
      tabs: {
        "tab-2": { kind: "running", since: 1, state: "running", ...SESSION },
        "tab-3": { kind: "attention", reason: "error", since: 1, state: "error", ...SESSION },
      },
    },
  })
}

function strip(activeId: string) {
  seedStatus()
  return (
    <TabStrip
      taskId="alpha"
      tabs={TABS}
      activeId={activeId}
      onSelect={() => {}}
      vendor="claude"
      liveTitles={new Map()}
      turnVendors={new Map()}
    />
  )
}

test("narrow strip shows the active tab truncated with a position counter", async () => {
  homeWithMode("always")
  const { frame } = await renderComponent(strip("tab-2"), { width: 46, height: 4, providers: { kv: true } })
  const out = await frame()
  expect(out).toContain("2/3")
  expect(out).toContain("…")
  expect(out).not.toContain("than fits")
})

test("desktop renders the boxed strip when the mode is `always`", async () => {
  homeWithMode("always")
  const { frame } = await renderComponent(strip("tab-2"), { width: 100, height: 4, providers: { kv: true } })
  const out = await frame()
  expect(out).not.toContain("2/3")
  expect(out).toContain("╭")
  expect(out).toContain("a much longer engine tab title")
})

test("desktop honours a stored `never`", async () => {
  homeWithMode("never")
  const { frame } = await renderComponent(strip("tab-2"), { width: 100, height: 4, providers: { kv: true } })
  expect(await frame()).not.toContain("╭")
})

test("narrow keeps each turn state its own tone, the way the wide strip does", async () => {
  homeWithMode("always")
  seedStatus()
  const glyphs: Record<string, readonly string[]> = {
    "tab-2": DEFAULT_GLYPHS.spinner,
    "tab-3": [DEFAULT_GLYPHS.attention],
  }
  async function chipFg(activeId: string) {
    const { spans } = await renderComponent(
      <TabStrip
        taskId="alpha"
        tabs={TABS}
        activeId={activeId}
        onSelect={() => {}}
        vendor="claude"
        liveTitles={new Map()}
        turnVendors={new Map()}
      />,
      { width: 46, height: 4, providers: { kv: true } },
    )
    const span = (await spans()).lines[0]?.spans.find((s) => (glyphs[activeId] ?? []).some((g) => s.text.includes(g)))
    expect(span).toBeDefined()
    return span
  }
  const running = await chipFg("tab-2")
  const error = await chipFg("tab-3")
  expect(running?.fg?.toInts()).not.toEqual(error?.fg?.toInts())
  const ambient = (
    await (await renderComponent(strip("tab-2"), { width: 46, height: 4, providers: { kv: true } })).spans()
  ).lines[2]?.spans[0]
  expect(running?.bg?.toInts()).toEqual(ambient?.bg?.toInts())
})
