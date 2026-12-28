/** @jsxImportSource @opentui/react */
import { expect, test } from "bun:test"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { WelcomeDialogView } from "../../src/tui-react/onboarding/host"
import { skillMissing } from "../../src/tui-react/workspace/skill-status"
import { act, renderComponent, waitForFrameText } from "./harness"

test("installing the skill from the welcome dialog clears the banner that asks for it", async () => {
  mkdirSync(join(process.env.HOME as string, ".claude"), { recursive: true })
  skillMissing.set(["Claude"])
  const { frame, mockInput } = await renderComponent(
    <WelcomeDialogView
      probe={() => Promise.resolve({ engines: ["claude"], signedOut: [], git: true })}
      shell={null}
      onDone={() => {}}
    />,
    { width: 100, height: 24 },
  )
  await waitForFrameText(frame, "Ready to start a session")
  act(() => mockInput.pressEnter())
  await waitForFrameText(frame, "Rove agent skill")
  act(() => mockInput.pressEnter())
  expect(await waitForFrameText(frame, "Keyboard basics")).toContain("Installed for")
  expect(skillMissing.get()).toEqual([])
})
