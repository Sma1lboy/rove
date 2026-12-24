/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { EnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { NewTaskPage } from "../../src/tui-react/component/new-task-dialog"
import { act, isolateHome, renderComponent, settle } from "./harness"

isolateHome()

const picks: Record<string, EnginePick> = { claude: { model: "remembered-model", modelEffort: "xhigh" } }

test("the dialog opens on the engine's last model and effort, and switching engines recalls each one's own", async () => {
  const handle = await renderComponent(
    <NewTaskPage
      defaultRepo=""
      savedRepos={[]}
      options={{ defaultVendor: "claude", availableVendors: ["claude", "codex"], recallPick: (v) => picks[v] ?? {} }}
      focused
      onDone={() => {}}
    />,
    { width: 100, height: 100, providers: { kv: true, dialog: true } },
  )
  await settle()
  const engineRow = async (vendor: string) => (await handle.frame()).split("\n").find((l) => l.includes(vendor)) ?? ""
  const switchEngine = async () => {
    act(() => handle.mockInput.pressKey("e", { ctrl: true }))
    await settle()
  }

  expect(await engineRow("claude")).toContain("remembered-model")
  expect(await engineRow("claude")).toContain("● xhigh")

  await switchEngine()
  expect(await engineRow("codex")).not.toContain("remembered-model")

  await switchEngine()
  expect(await engineRow("claude")).toContain("remembered-model")
  expect(await engineRow("claude")).toContain("● xhigh")
})
