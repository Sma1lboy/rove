/** @jsxImportSource @opentui/react */

import { afterAll, spyOn, test } from "bun:test"
import * as version from "@sma1lboy/rove-core/version.ts"
import { UpdatePage } from "../../src/tui-react/component/update-page"
import { renderComponent, waitForFrameText } from "./harness"

const latest = spyOn(version, "checkLatestVersion").mockResolvedValue({
  latest: "0.9.345-next.1234567890",
  hasUpdate: true,
} as never)
const notes = spyOn(version, "fetchReleaseNotesRange").mockResolvedValue([])
afterAll(() => {
  latest.mockRestore()
  notes.mockRestore()
})

test("the version on offer is whole in a narrow window", async () => {
  const { frame } = await renderComponent(<UpdatePage onClose={() => {}} />, { width: 46, height: 20 })
  await waitForFrameText(frame, "v0.9.345-next.1234567890")
})
