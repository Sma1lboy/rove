/** @jsxImportSource @opentui/react */
import { expect, test } from "bun:test"
import { flushDrafts, loadDrafts } from "../../src/state/drafts"
import { AutomationComposer } from "../../src/tui-react/component/automation-composer-dialog"
import { GateDecisionDialog } from "../../src/tui-react/component/gate-decision-dialog"
import { NewTaskPage } from "../../src/tui-react/component/new-task-dialog"
import { QuickTaskComposer } from "../../src/tui-react/component/quick-task-composer"
import { RunAgainDialog } from "../../src/tui-react/component/run-again-dialog"
import { useT } from "../../src/tui-react/i18n"
import { type DialogContext, useDialog } from "../../src/tui-react/ui/dialog"
import type { HeldQueue } from "../../src/tui-react/workspace/queued/held-queue"
import { changeQueued } from "../../src/tui-react/workspace/queued/queued-dialog"
import { act, isolateHome, renderComponent, settle, waitForFrameText } from "./harness"

isolateHome()

type T = ReturnType<typeof useT>
type Open = (dialog: DialogContext, t: T) => Promise<unknown>

const gate = (id: string) => ({ id, question: `Question ${id}?`, options: [] }) as never
const fork =
  (id: string): Open =>
  (dialog) =>
    QuickTaskComposer.show(dialog, {
      draftKey: `fork/${id}`,
      repoLabel: "demo",
      engines: ["claude"],
      defaultVendor: "claude",
      defaultBaseRef: "main",
      engineLabel: (v) => v,
    })
const again =
  (id: string): Open =>
  (dialog) =>
    RunAgainDialog.show(dialog, { draftKey: `run-again/${id}`, taskTitle: id, prompt: "Brief.", target: "demo" })
const queued =
  (id: string): Open =>
  (dialog, t) =>
    changeQueued(dialog, t, { edit: async () => ({ reason: "gone" }) } as unknown as HeldQueue, [
      { id, taskId: "T1", tabId: "tab-1", text: "Queued.", expectReport: false, at: 1, waits: "turn" },
    ])

async function mount(open: Open) {
  const settled: unknown[] = []
  let show = () => {}
  function Driver() {
    const dialog = useDialog()
    const t = useT()
    show = () => void open(dialog, t).then((value) => settled.push(value))
    return <text>behind</text>
  }
  const view = await renderComponent(<Driver />, {
    providers: { dialog: true, kv: true, notifications: true },
    width: 100,
    height: 40,
  })
  return { ...view, settled, show: () => act(async () => show()) }
}
type View = Awaited<ReturnType<typeof mount>>

async function gone(view: View, text: string) {
  const deadline = Date.now() + 3_000
  while ((await view.frame()).includes(text)) {
    if (Date.now() > deadline) throw new Error(`still showing ${text}:\n${await view.frame()}`)
    await settle(20)
  }
}
const enter = (view: View) => act(async () => view.mockInput.pressEnter())
const tab = (view: View) => act(async () => view.mockInput.pressTab())
const toEditor = async (view: View) => {
  await waitForFrameText(view.frame, "Queued.")
  await act(async () => view.mockInput.pressArrow("right"))
  await enter(view)
  await waitForFrameText(view.frame, "enter save")
}

const PLACES: { name: string; open: Open; other: Open; ready: string; reach?: (view: View) => Promise<unknown> }[] = [
  { name: "fork", open: fork("A"), other: fork("B"), ready: "enter create" },
  { name: "run again", open: again("A"), other: again("B"), ready: "Brief.", reach: tab },
  {
    name: "answer",
    open: (dialog) => GateDecisionDialog.show(dialog, { gate: gate("A"), taskTitle: "demo" }),
    other: (dialog) => GateDecisionDialog.show(dialog, { gate: gate("B"), taskTitle: "demo" }),
    ready: "Question",
  },
  { name: "queued message", open: queued("A"), other: queued("B"), ready: "Queued.", reach: toEditor },
]

for (const { name, open, other, ready, reach } of PLACES)
  test(`${name}: escape, a click outside and a restart keep the text, and it never shows in another one`, async () => {
    const first = await mount(open)
    const start = async (view: View) => {
      await view.show()
      await waitForFrameText(view.frame, ready)
      await reach?.(view)
    }
    await start(first)
    await act(async () => first.mockInput.typeText("half a thought "))
    await waitForFrameText(first.frame, "half a thought")
    act(() => first.mockInput.pressEscape())
    await gone(first, "half a thought")
    await start(first)
    await waitForFrameText(first.frame, "half a thought")
    await act(async () => {
      await first.mockMouse.click(0, 39)
    })
    await gone(first, "half a thought")
    first.destroy()
    flushDrafts()
    loadDrafts()

    const second = await mount(other)
    await start(second)
    expect(await second.frame()).not.toContain("half a thought")
    second.destroy()

    const back = await mount(open)
    await start(back)
    await waitForFrameText(back.frame, "half a thought")
    await enter(back)
    if (name === "queued message") {
      await start(back)
      await waitForFrameText(back.frame, "half a thought")
    }
    expect(back.settled.length).toBe(1)
  })

test("a routine's name and prompt come back after escape, over the project it opens on now", async () => {
  const open =
    (repo: string): Open =>
    (dialog) =>
      AutomationComposer.show(dialog, { repos: ["/w/one", "/w/two"], defaultRepo: repo })
  const first = await mount(open("/w/one"))
  await first.show()
  await waitForFrameText(first.frame, "enter create")
  await act(async () => first.mockInput.typeText("nightly sweep"))
  act(() => first.mockInput.pressEscape())
  await gone(first, "nightly sweep")
  first.destroy()
  const back = await mount(open("/w/two"))
  await back.show()
  await waitForFrameText(back.frame, "nightly sweep")
})

test("the new session page keeps its message when it is left, and gives it up once the session exists", async () => {
  const done: { sent?: () => void }[] = []
  const page = () =>
    renderComponent(
      <NewTaskPage defaultRepo="" savedRepos={[]} focused onDone={(value) => value && done.push(value as never)} />,
      { providers: { dialog: true, kv: true, notifications: true }, width: 100, height: 40 },
    )
  const first = await page()
  await waitForFrameText(first.frame, "New")
  await act(async () => first.mockInput.typeText("write the parser"))
  first.destroy()
  const back = await page()
  await waitForFrameText(back.frame, "write the parser")
  await act(async () => back.mockInput.pressEnter())
  expect(done).toHaveLength(1)
  back.destroy()
  const failed = await page()
  await waitForFrameText(failed.frame, "write the parser")
  failed.destroy()
  done[0]?.sent?.()
  const after = await page()
  await waitForFrameText(after.frame, "New")
  expect(await after.frame()).not.toContain("write the parser")
})
