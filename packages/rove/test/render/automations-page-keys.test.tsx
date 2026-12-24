/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { AutomationsPage } from "../../src/tui-react/component/automations-page"
import { renderComponent, settle, waitForFrameText } from "./harness"

const NOW = Date.now()
const AUTOMATION = {
  id: "a1",
  name: "weekday audit",
  repo: "/x/rove",
  prompt: "audit",
  schedule: "0 9 * * MON-FRI",
  enabled: true,
  nextRunAt: new Date(NOW + 100 * 60_000).toISOString(),
  missedRunGraceMinutes: 60,
  createdAt: "2026-07-01T00:00:00Z",
  updatedAt: "2026-07-01T00:00:00Z",
}

const ONLINE = createStateCell("online")

const EMPTY_LOADED = "No routines scheduled."

async function waitUntil(check: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 3_000
  while (!(await check())) {
    if (Date.now() >= deadline) throw new Error("condition not met within 3000ms")
    await settle(20)
  }
}

function orchestrator(automations: unknown[] = []) {
  return {
    connectionStateSignal: () => ONLINE,
    listAutomations: async () => ({ automations, keepsDaemonAlive: automations.length > 0 }),
    automationRuns: async () => ({ runs: [] }),
    listTasks: () => [{ repo: "/x/rove" }],
  }
}

test("esc closes the create flow", async () => {
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage orchestrator={orchestrator() as never} focused={true} onClose={() => {}} />,
    { width: 60, height: 16, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, EMPTY_LOADED)
  mockInput.typeText("n")
  await waitForFrameText(frame, "New routine")
  mockInput.pressEscape()
  await waitUntil(async () => !(await frame()).includes("New routine"))
})

test("esc closes the page", async () => {
  let closed = false
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage
      orchestrator={orchestrator() as never}
      focused={true}
      onClose={() => {
        closed = true
      }}
    />,
    { width: 60, height: 16, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, EMPTY_LOADED)
  mockInput.pressEscape()
  await waitUntil(() => closed)
})

test("keys stay dead while another pane holds focus", async () => {
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage orchestrator={orchestrator() as never} focused={false} onClose={() => {}} />,
    { width: 60, height: 16, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, EMPTY_LOADED)
  mockInput.typeText("n")
  expect(await frame()).not.toContain("New routine")
})

test("the schedule row is five editable cells, not a text field", async () => {
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage orchestrator={orchestrator() as never} focused={true} onClose={() => {}} />,
    { width: 72, height: 30, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, EMPTY_LOADED)
  mockInput.typeText("n")
  await waitForFrameText(frame, "New routine")
  mockInput.pressTab()
  mockInput.pressTab()
  mockInput.pressTab()
  mockInput.pressTab()
  mockInput.pressTab()
  const before = await waitForFrameText(frame, "weekdays at 09:00")
  expect(before).toMatch(/min.*hour.*day.*month.*weekday/)

  mockInput.pressArrow("right")
  mockInput.pressArrow("up")

  expect(await frame()).not.toContain("weekdays at 09:00")
})

test("a selected routine offers an on-demand run", async () => {
  const { frame } = await renderComponent(
    <AutomationsPage orchestrator={orchestrator([AUTOMATION]) as never} focused={true} onClose={() => {}} />,
    { width: 74, height: 20, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, "run now")
})

test.each([
  { taskRepo: "/x/rove", focusRepo: "/x/rove" },
  { taskRepo: "C:\\Projects\\demo", focusRepo: "c:/Projects/demo" },
])("composer binds an existing task with the selected engine tab: %o", async ({ taskRepo, focusRepo }) => {
  const calls: unknown[] = []
  const orch = {
    ...orchestrator(),
    listTasks: () => [{ id: "existing", title: "My existing task", repo: taskRepo }],
    createAutomation: async (draft: unknown) => {
      calls.push(draft)
      return {}
    },
  }
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage orchestrator={orch as never} focused={true} focusRepo={focusRepo} onClose={() => {}} />,
    { width: 100, height: 48, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, EMPTY_LOADED)
  mockInput.typeText("n")
  await waitForFrameText(frame, "New routine")
  mockInput.typeText("Existing routine")
  mockInput.pressTab()
  mockInput.pressTab()
  await frame()
  mockInput.pressArrow("down")
  const bound = await frame()
  expect(bound).toContain("My existing task")
  expect(bound).toContain("EXISTING ENGINE TAB")
  mockInput.pressTab()
  await frame()
  mockInput.pressArrow("right")
  mockInput.pressBackspace()
  mockInput.typeText("2")
  mockInput.pressTab()
  await frame()
  mockInput.typeText("Run the report")
  mockInput.pressTab()
  mockInput.pressTab()
  mockInput.pressTab()
  await frame()
  mockInput.pressEnter()
  await waitUntil(() => calls.length > 0)
  expect(calls).toEqual([
    expect.objectContaining({
      name: "Existing routine",
      target: { kind: "existing-tab", taskId: "existing", tabId: "tab-2" },
    }),
  ])
})

test("a bound routine shows its exact target in the detail box", async () => {
  const bound = { ...AUTOMATION, target: { kind: "existing-tab", taskId: "existing", tabId: "tab-2" } }
  const orch = {
    ...orchestrator([bound]),
    listTasks: () => [{ id: "existing", title: "My existing task", repo: "/x/rove" }],
    automationRuns: async () => ({
      runs: [
        {
          id: "run",
          runNumber: 1,
          status: "dispatched",
          trigger: "scheduled",
          at: new Date().toISOString(),
          taskId: "existing",
          tabId: "tab-2",
        },
      ],
    }),
  }
  const { frame } = await renderComponent(
    <AutomationsPage orchestrator={orch as never} focused={true} onClose={() => {}} />,
    { width: 110, height: 28, providers: { dialog: true, notifications: true } },
  )
  const text = await waitForFrameText(frame, "My existing task / tab-2")
  expect(text).toContain("tab-2")
})

test("a routine says what its runs launch on: the model on its row, engine and model in the detail", async () => {
  const pinned = { ...AUTOMATION, vendor: "codex", model: "gpt-9-test", modelEffort: "high" }
  const bound = {
    ...AUTOMATION,
    id: "a2",
    name: "bound one",
    vendor: "codex",
    model: "never-shown",
    target: { kind: "existing-tab", taskId: "existing", tabId: "tab-2" },
  }
  const { frame } = await renderComponent(
    <AutomationsPage orchestrator={orchestrator([pinned, bound]) as never} focused={true} onClose={() => {}} />,
    { width: 130, height: 30, providers: { dialog: true, notifications: true } },
  )
  const text = await waitForFrameText(frame, "0 9 * * MON-FRI · gpt-9-test")
  expect(text).toContain("Codex · gpt-9-test · high")
  expect(text).not.toContain("never-shown")
})

test("a click on an older run opens that run's task, not the latest", async () => {
  const run = (n: number, taskId: string) => ({
    id: `run-${n}`,
    runNumber: n,
    status: "dispatched",
    trigger: "scheduled",
    at: new Date(NOW - (3 - n) * 60_000).toISOString(),
    taskId,
  })
  const orch = {
    ...orchestrator([AUTOMATION]),
    automationRuns: async () => ({ runs: [run(2, "newer"), run(1, "older")] }),
  }
  const opened: string[] = []
  const { frame, mockMouse } = await renderComponent(
    <AutomationsPage
      orchestrator={orch as never}
      focused={true}
      onClose={() => {}}
      onOpenTask={(id) => opened.push(id)}
    />,
    { width: 110, height: 28, providers: { dialog: true, notifications: true } },
  )
  const lines = (await waitForFrameText(frame, "#1 ")).split("\n")
  const y = lines.findIndex((line) => line.includes("#1 "))
  expect(y).toBeGreaterThan(0)
  await mockMouse.click((lines[y] ?? "").indexOf("#1 ") + 1, y)
  expect(opened).toEqual(["older"])
})

test("event-driven routines render their trigger source without a cron schedule and can be composed in Event mode", async () => {
  const calls: unknown[] = []
  const eventRoutine = {
    id: "ev-1",
    name: "fix red ci",
    repo: "/x/rove",
    prompt: "Fix failing checks",
    eventTriggers: [{ kind: "ci_failed", filter: { branch: "main" } }],
    enabled: true,
    missedRunGraceMinutes: 60,
    createdAt: "2026-07-01T00:00:00Z",
    updatedAt: "2026-07-01T00:00:00Z",
  }
  const orch = {
    ...orchestrator([eventRoutine]),
    createAutomation: async (draft: unknown) => {
      calls.push(draft)
      return {}
    },
  }
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage orchestrator={orch as never} focused={true} focusRepo="/x/rove" onClose={() => {}} />,
    { width: 110, height: 34, providers: { dialog: true, notifications: true } },
  )
  const rendered = await waitForFrameText(frame, "on ci_failed (main)")
  expect(rendered).toContain("events: ci_failed (main)")

  mockInput.typeText("n")
  await waitForFrameText(frame, "New routine")
  mockInput.typeText("PR reviewer")
  mockInput.pressTab()
  mockInput.pressTab()
  mockInput.pressTab()
  await frame()
  mockInput.typeText("Review requested PR")
  mockInput.pressTab()
  await frame()
  mockInput.pressArrow("right")
  await frame()
  mockInput.pressTab()
  await waitForFrameText(frame, "EVENT SOURCE")
  mockInput.pressArrow("down")
  mockInput.pressTab()
  await frame()
  mockInput.typeText("release/*")
  mockInput.pressTab()
  await frame()
  mockInput.pressEnter()
  await waitUntil(() => calls.length > 0)
  expect(calls).toEqual([
    expect.objectContaining({
      name: "PR reviewer",
      eventTriggers: [{ kind: "pr_review_requested", filter: { branch: "release/*" } }],
    }),
  ])
  expect(calls[0]).not.toHaveProperty("schedule")
})

test("/ filters the routines; enter keeps the filter for the row keys, esc clears it before closing", async () => {
  const other = { ...AUTOMATION, id: "a2", name: "nightly deps bump", repo: "/x/site" }
  let closed = false
  const toggled: string[] = []
  const orch = {
    ...orchestrator([AUTOMATION, other]),
    setAutomationEnabled: async (id: string) => {
      toggled.push(id)
    },
  }
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage
      orchestrator={orch as never}
      focused={true}
      onClose={() => {
        closed = true
      }}
    />,
    { width: 90, height: 24, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, "nightly deps bump")
  mockInput.typeText("/")
  await waitForFrameText(frame, "filter by name")
  mockInput.typeText("site deps")
  await waitUntil(async () => !(await frame()).includes("weekday audit"))
  expect(await frame()).toContain("1/2")

  mockInput.pressEnter()
  await frame()
  mockInput.typeText("e")
  await waitUntil(() => toggled.length > 0)
  expect(toggled).toEqual(["a2"])

  mockInput.pressEscape()
  await waitForFrameText(frame, "weekday audit")
  expect(closed).toBe(false)

  mockInput.typeText("/")
  await waitForFrameText(frame, "filter by name")
  mockInput.typeText("zzz")
  await waitForFrameText(frame, "No routine matches")
  mockInput.pressEscape()
  await waitForFrameText(frame, "nightly deps bump")
  expect(closed).toBe(false)
  mockInput.pressEscape()
  await waitUntil(() => closed)
})

test.each([
  { width: 80, height: 24 },
  { width: 58, height: 17 },
])("a small window shows the picked routine, its whole schedule and Run now at $width by $height", async (size) => {
  const names = ["Weekly dependency audit", "Lint on weekday mornings", "Release notes draft", "Triage new issues"]
  const { frame, mockInput } = await renderComponent(
    <AutomationsPage
      orchestrator={
        orchestrator(names.map((name, i) => ({ ...AUTOMATION, id: `a${i}`, name, prompt: `prompt ${i}` }))) as never
      }
      focused={true}
      onClose={() => {}}
    />,
    { ...size, providers: { dialog: true, notifications: true } },
  )
  for (const [i, name] of names.entries()) {
    const text = await waitForFrameText(frame, `prompt ${i}`)
    const lines = text.split("\n")
    const row = lines.findIndex((line) => line.includes(name))
    expect(row).toBeGreaterThan(0)
    expect(lines[row + 1]).toContain("0 9 * * MON-FRI")
    expect(text).toContain("[ run now ]")
    mockInput.typeText("j")
    await settle()
  }
})

test("the picked routine is still on screen after the window shrinks", async () => {
  const list = Array.from({ length: 9 }, (_, i) => ({ ...AUTOMATION, id: `a${i}`, name: `routine ${i}` }))
  const { frame, mockInput, resize } = await renderComponent(
    <AutomationsPage orchestrator={orchestrator(list) as never} focused={true} onClose={() => {}} />,
    { width: 110, height: 60, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, "routine 0")
  mockInput.typeText("jjjjjj")
  await settle()
  await frame()
  resize(60, 20)
  await waitForFrameText(frame, "routine 6")
})
