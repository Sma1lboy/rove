/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { ReactNode } from "react"
import { IssueDetailDialogView, type IssueDetailOutcome } from "../../src/bundled-mods/kanban/issue-detail-dialog"
import { AutomationComposer } from "../../src/tui-react/component/automation-composer-dialog"
import { NewTaskDialogView } from "../../src/tui-react/component/new-task-dialog/dialog"
import { SettingsDialog } from "../../src/tui-react/component/settings-dialog"
import { useKV } from "../../src/tui-react/context/kv"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { act, isolateHome, openSettingsSection, renderComponent, settle, waitForFrameText } from "./harness"

isolateHome()

const react = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }

async function mount(ui: ReactNode) {
  const view = await renderComponent(ui, {
    width: 120,
    height: 60,
    providers: { kv: true, dialog: true, notifications: true },
  })
  const oneRead = async (bytes: string) => {
    react.IS_REACT_ACT_ENVIRONMENT = false
    try {
      view.renderer.stdin.emit("data", Buffer.from(bytes))
      await settle()
    } finally {
      react.IS_REACT_ACT_ENVIRONMENT = true
    }
  }
  return { ...view, oneRead }
}

for (const [name, key] of [
  ["Enter", "\r"],
  ["Tab", "\t"],
] as const)
  test(`new story: what is typed right after ${name} is the description, and ctrl+s saves both`, async () => {
    const outcomes: IssueDetailOutcome[] = []
    const { oneRead } = await mount(
      <IssueDetailDialogView
        draftKey={crypto.randomUUID()}
        issue={{ id: 1, title: "", status: "open", created: "2026-08-15", body: "" }}
        mode="create"
        engines={["claude"]}
        defaultVendor="claude"
        engineLabel={() => "Claude"}
        onSubmit={(outcome) => outcomes.push(outcome)}
        onCancel={() => {}}
      />,
    )
    await oneRead(`Fix the flake${key}More words\x13`)
    expect(outcomes).toMatchObject([{ kind: "create", title: "Fix the flake", body: "More words" }])
  })

test("new session, Clone tab: Enter after the address moves on to the parent folder", async () => {
  const { oneRead, frame } = await mount(
    <NewTaskDialogView
      defaultRepo=""
      savedRepos={[]}
      defaultCloneParent="/tmp/rove-no-such-parent"
      onSubmit={() => {}}
      onCancel={() => {}}
    />,
  )
  await oneRead("\x1dhttps://a.test/b.git\r-two")
  const shown = await frame()
  expect(shown).toMatch(/https:\/\/a\.test\/b\.git\s/)
  expect(shown).toContain("/tmp/rove-no-such-parent-two")
})

test("new routine: Enter after the name leaves the name alone", async () => {
  let show = () => {}
  function Driver() {
    const dialog = useDialog()
    show = () => void AutomationComposer.show(dialog, { repos: ["/w/one"], defaultRepo: "/w/one" })
    return null
  }
  const { oneRead, frame } = await mount(<Driver />)
  await act(async () => show())
  await waitForFrameText(frame, "enter create")
  await oneRead("nightly\rzz")
  expect(await frame()).toMatch(/nightly\s/)
})

test("feedback: Enter after the title moves on to the message", async () => {
  const Driver = () => <SettingsDialog kv={useKV()} onClose={() => {}} />
  const view = await mount(<Driver />)
  await openSettingsSection(view, "feedback")
  act(() => view.mockInput.pressKey("l"))
  await view.oneRead("It froze\rwhile typing")
  const shown = await view.frame()
  expect(shown).toMatch(/It froze\s/)
  expect(shown).toContain("while typing")
})
