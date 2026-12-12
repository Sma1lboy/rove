/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { ContinueEngineDialogView } from "../../src/tui-react/component/continue-engine-dialog"
import { renderComponent } from "./harness"

test("continue dialog at 46 cols keeps its full footer hint across wrapped lines", async () => {
  const { frame } = await renderComponent(
    <ContinueEngineDialogView
      availableVendors={["claude", "codex"]}
      defaultVendor="claude"
      source="demo"
      destination="child"
      replace={false}
      plan={async () => ({ kind: "fork", sessionId: "s" })}
      onSubmit={() => {}}
      onCancel={() => {}}
    />,
    { width: 46, height: 24, providers: { dialog: true } },
  )
  const out = await frame()
  expect(out).toContain("←/→ or h/l choose")
  expect(out.replace(/\n/g, " ")).toMatch(/esc\s+cancel|esc cancel/)
})
