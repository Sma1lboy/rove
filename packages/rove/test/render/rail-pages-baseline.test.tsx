/** @jsxImportSource @opentui/react */

import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { pageEntries } from "../../src/tui-react/pages/registry"
import { type HostPageDeps, renderContentPage } from "../../src/tui-react/workspace/host-pages"
import { renderComponent, waitForFrameText } from "./harness"

let previousHome: string | undefined
beforeAll(() => {
  previousHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-rail-baseline-"))
})
afterAll(() => {
  if (previousHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = previousHome
})

const TEXT_RGB: readonly [number, number, number, number] = [234, 231, 223, 255]

const SELECTED_TASK = { id: "t1", repo: "/x/rove" } as unknown as Task
const ONLINE = createStateCell("online")

function fakeOrchestrator(): RemoteOrchestrator {
  return {
    listTasks: () => [SELECTED_TASK],
    listAutomations: async () => ({ automations: [], keepsDaemonAlive: false }),
    automationRuns: async () => ({ runs: [] }),
    listIssueRepos: async () => ["/x/rove"],
    listIssues: async () => ({ repoRoot: "/x/rove", exists: true, nextId: 99, issues: [] }),
    listWorkItems: async () => ({ items: [] }),
    connectionStateSignal: () => ONLINE,
    activeTaskSignal: () => ({ get: () => null }),
  } as unknown as RemoteOrchestrator
}

function deps(overrides: Partial<HostPageDeps>): HostPageDeps {
  return {
    orchestrator: fakeOrchestrator(),
    selectedTask: SELECTED_TASK,
    nav: "terminal",
    pages: pageEntries(),
    worktreesOpen: false,
    updateOpen: false,
    closeWorktrees: () => {},
    closePage: () => {},
    closeUpdate: () => {},
    activateTask: () => {},
    contentFocused: true,
    engineStates: new Map(),
    ...overrides,
  }
}

async function renderPage(title: string, overrides: Partial<HostPageDeps>, ready: string) {
  const { frame, spans } = await renderComponent(<box>{renderContentPage(deps(overrides))}</box>, {
    width: 80,
    height: 24,
    providers: { dialog: true, kv: true, notifications: true },
  })
  const text = await waitForFrameText(frame, ready)
  const line = text.split("\n").find((l) => l.includes(title))
  expect(line).toBeDefined()
  const titleSpan = (await spans()).lines.flatMap((l) => l.spans).find((span) => span.text.includes(title))
  expect(titleSpan).toBeDefined()
  return { text, line: line as string, titleSpan: titleSpan as NonNullable<typeof titleSpan> }
}

type RailPage = {
  title: string
  body: readonly string[]
  overrides: Partial<HostPageDeps>
}

const RAIL_PAGES: readonly RailPage[] = [
  { title: "Kanban", body: ["rove", "╭"], overrides: { nav: "kanban.board" } },
  { title: "ROUTINES", body: ["No routines scheduled."], overrides: { nav: "automations" } },
  { title: "ISSUES", body: ["No open issues."], overrides: { nav: "issues.github" } },
]

for (const page of RAIL_PAGES) {
  test(`rail page ${page.title} paints its title in theme.text`, async () => {
    const { titleSpan } = await renderPage(page.title, page.overrides, page.body.at(-1)!)
    expect(titleSpan.fg).toBeDefined()
    expect(titleSpan.fg?.toInts()).toEqual([...TEXT_RGB])
  })

  test(`rail page ${page.title} starts its title and BODY at x=1`, async () => {
    const { text, line: titleLine } = await renderPage(page.title, page.overrides, page.body.at(-1)!)
    expect(titleLine.startsWith(` ${page.title}`)).toBe(true)
    const insets = page.body.map((anchor) => {
      const line = text.split("\n").find((l) => l.includes(anchor)) ?? `<${anchor} not on screen>`
      return /^ \S/.test(line) ? "x=1" : line
    })
    expect(insets).toEqual(page.body.map(() => "x=1"))
  })
}
