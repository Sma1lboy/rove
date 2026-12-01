/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { Terminal } from "../../src/tui-react/panes/terminal/Terminal"
import { createScriptedPtyRegistry } from "../../src/tui/panes/terminal/pty-scripted"
import { act, renderComponent, settle } from "./harness"

async function until(check: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!check() && Date.now() < deadline) await settle(25)
}

test("a multi-line paste is delivered as one paste, never as Enter", async () => {
  const harness = createScriptedPtyRegistry()
  const { mockInput, frame } = await renderComponent(
    <Terminal cwd="/wt" taskId="paste-newlines" focused registry={harness.registry} />,
    { width: 60, height: 12, providers: { dialog: true } },
  )
  await frame()
  await until(() => harness.ptys.at(-1)?.attached === true)

  act(() => mockInput.pressKey("\x1b[200~first line\rsecond line\x1b[201~"))
  const pty = harness.last()
  await until(() => pty.pastes.length > 0)
  expect(pty.pastes).toEqual(["first line\rsecond line"])
  expect(pty.writeLog.join("")).not.toContain("\r")
})
