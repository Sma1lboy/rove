/** @jsxImportSource @opentui/react */
import { expect, test } from "bun:test"
import { createStateCell } from "@sma1lboy/rove-core/lib/external-store.ts"
import { WorkItemsPage } from "../../src/bundled-plugins/issues/work-items-page"
import { KanbanPage } from "../../src/bundled-plugins/kanban/kanban-page"
import { AutomationsPage } from "../../src/tui-react/component/automations-page"
import { ToastOverlay } from "../../src/tui-react/component/toast-overlay"
import { isolateHome, renderComponent, settle, waitForFrameText } from "./harness"

isolateHome()

const REPO = "/repos/rove"

function issue(id: number, over: Record<string, unknown> = {}) {
  return { id, title: `story-${id}`, status: "open", created: "2026-08-01", body: "", ...over }
}

async function waitUntil(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 3_000
  while (!check()) {
    if (Date.now() >= deadline) throw new Error("condition not met within 3000ms")
    await settle(20)
  }
}

async function coloredSpans(spans: () => Promise<import("@opentui/core").CapturedFrame>) {
  return (await spans()).lines.flatMap((line) => line.spans)
}

async function expectErrorToast(
  frame: string,
  spans: () => Promise<import("@opentui/core").CapturedFrame>,
  message: string,
  mutedNeedle: string,
): Promise<void> {
  expect(frame).toContain("✕")
  expect(frame).toContain(message)
  const all = await coloredSpans(spans)
  const messageSpan = all.find((span) => span.text.includes(message))
  const mutedSpan = all.find((span) => span.text.includes(mutedNeedle))
  expect(messageSpan).toBeDefined()
  expect(mutedSpan).toBeDefined()
  expect(
    (messageSpan as NonNullable<typeof messageSpan>).fg.equals((mutedSpan as NonNullable<typeof mutedSpan>).fg),
  ).toBe(false)
}

test("kanban: a failed issue delete shows an error toast, not just a log line", async () => {
  const orch = {
    listTasks: () => [{ repo: REPO }],
    listIssueRepos: async () => [REPO],
    listIssues: async () => ({ repoRoot: REPO, exists: true, nextId: 9, issues: [issue(1)] }),
    activeTaskSignal: () => ({ get: () => null }),
    mutateIssue: async () => {
      throw new Error("issues store is read-only")
    },
  } as never
  const { frame, spans, mockInput } = await renderComponent(
    <>
      <KanbanPage
        orchestrator={orch}
        focused={true}
        onClose={() => {}}
        onStartChat={async () => {}}
        onOpenTask={() => {}}
      />
      <ToastOverlay />
    </>,
    { width: 120, height: 30, providers: { dialog: true, kv: true, notifications: true } },
  )
  await waitForFrameText(frame, "story-1")
  mockInput.pressArrow("down")
  await frame()
  mockInput.typeText("d")
  await waitForFrameText(frame, "Delete story #1?")
  mockInput.pressArrow("right")
  await frame()
  mockInput.pressEnter()
  const text = await waitForFrameText(frame, "Couldn't delete story #1")
  expect(text).toContain("story-1")
  await expectErrorToast(text, spans, "Couldn't delete story #1", "No cards")
})

const AUTOMATION = {
  id: "a1",
  name: "weekday audit",
  repo: "/x/rove",
  prompt: "audit",
  schedule: "0 9 * * MON-FRI",
  enabled: true,
  nextRunAt: new Date(Date.now() + 100 * 60_000).toISOString(),
  missedRunGraceMinutes: 60,
  createdAt: "2026-07-01T00:00:00Z",
  updatedAt: "2026-07-01T00:00:00Z",
}

const ONLINE = createStateCell("online")

test("automations: a failed delete shows an error toast instead of a muted line", async () => {
  const orch = {
    connectionStateSignal: () => ONLINE,
    listAutomations: async () => ({ automations: [AUTOMATION], keepsDaemonAlive: true }),
    automationRuns: async () => ({ runs: [] }),
    listTasks: () => [{ repo: "/x/rove" }],
    deleteAutomation: async () => {
      throw new Error("daemon refused")
    },
  } as never
  const { frame, spans, mockInput } = await renderComponent(
    <>
      <AutomationsPage orchestrator={orch} focused={true} onClose={() => {}} />
      <ToastOverlay />
    </>,
    { width: 90, height: 22, providers: { dialog: true, notifications: true } },
  )
  await waitForFrameText(frame, "weekday audit")
  mockInput.typeText("d")
  await waitForFrameText(frame, "Delete routine?")
  mockInput.pressArrow("right")
  await frame()
  mockInput.pressEnter()
  await waitForFrameText(frame, 'Couldn\'t delete "weekday audit"')
  await expectErrorToast(await frame(), spans, 'Couldn\'t delete "weekday audit"', "in 1h")
})

const WORK_ITEM = {
  number: 42,
  title: "Fix the thing",
  author: "octocat",
  labels: ["bug", "p2"],
  updatedAt: new Date().toISOString(),
}

function workItemsOrch(over: Record<string, unknown> = {}) {
  return {
    listTasks: () => [{ repo: "/x/rove" }],
    listWorkItems: async () => ({ items: [WORK_ITEM] }),
    ...over,
  } as never
}

test("work-items: a failed start shows an error toast instead of a muted line", async () => {
  const orch = workItemsOrch({
    startWorkItem: async () => {
      throw new Error("gh CLI missing")
    },
  })
  const { frame, spans, mockInput } = await renderComponent(
    <>
      <WorkItemsPage orchestrator={orch} focused={true} onClose={() => {}} />
      <ToastOverlay />
    </>,
    { width: 90, height: 20, providers: { notifications: true } },
  )
  await waitForFrameText(frame, "#42")
  mockInput.pressEnter()
  await waitForFrameText(frame, "Couldn't start work on #42")
  await expectErrorToast(await frame(), spans, "Couldn't start work on #42", "rove")
})

test("work-items: a started item opens its task", async () => {
  let opened: string | undefined
  const orch = workItemsOrch({
    startWorkItem: async () => ({ started: true, taskId: "T9", title: "Fix the thing" }),
  })
  const { frame, mockInput } = await renderComponent(
    <WorkItemsPage
      orchestrator={orch}
      focused={true}
      onClose={() => {}}
      onOpenTask={(id) => {
        opened = id
      }}
    />,
    { width: 90, height: 20, providers: { notifications: true } },
  )
  await waitForFrameText(frame, "#42")
  mockInput.pressEnter()
  await waitUntil(() => opened !== undefined)
  expect(opened).toBe("T9")
})

test("work-items: an item whose engine did not start says so inline", async () => {
  const orch = workItemsOrch({
    startWorkItem: async () => ({ started: false, taskId: "T9", title: "Fix the thing" }),
  })
  const { frame, mockInput } = await renderComponent(
    <WorkItemsPage orchestrator={orch} focused={true} onClose={() => {}} />,
    { width: 90, height: 20, providers: { notifications: true } },
  )
  await waitForFrameText(frame, "#42")
  mockInput.pressEnter()
  await waitForFrameText(frame, "its engine did not start")
})

test("work-items: list rows render with number, labels, and age", async () => {
  const { frame } = await renderComponent(
    <WorkItemsPage orchestrator={workItemsOrch()} focused={true} onClose={() => {}} />,
    { width: 90, height: 20, providers: { notifications: true } },
  )
  const text = await waitForFrameText(frame, "octocat · bug · p2")
  expect(text).toContain("#42")
  expect(text).toContain("Fix the thing")
  expect(text).toContain("octocat · bug · p2")
  expect(text).toMatch(/\b\d+[smhd]\b/)
})

test("work-items: a failed list names the fix inline", async () => {
  const orch = workItemsOrch({
    listWorkItems: async () => {
      throw new Error("no-remote: origin is not a GitHub remote")
    },
  })
  const { frame } = await renderComponent(<WorkItemsPage orchestrator={orch} focused={true} onClose={() => {}} />, {
    width: 90,
    height: 20,
    providers: { notifications: true },
  })
  const text = await waitForFrameText(frame, "git remote add origin")
  expect(text).toContain("no-remote: origin is not a GitHub remote")
  expect(text).toContain("git remote add origin")
})
