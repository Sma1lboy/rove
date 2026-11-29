/** @jsxImportSource @opentui/react */
/**
 * Render tests for TUI Settings search: `/` opens the search input, typing filters across
 * sections in the right column, `q` types into the query without closing Settings, `enter`
 * jumps directly into the target section's body row, and `esc` cancels search before closing.
 */

import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SettingsDialog } from "../../src/tui-react/component/settings-dialog"
import { useKV } from "../../src/tui-react/context/kv"
import { act, renderComponent, settle, waitForFrameText } from "./harness"

const savedHome = process.env.ROVE_HOME_DIR
afterAll(() => {
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
})

function Driver(props: { onClose: () => void }) {
  const kv = useKV()
  return <SettingsDialog kv={kv} onClose={props.onClose} />
}

async function mountSettings(onClose: () => void = () => {}) {
  process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-settings-search-"))
  return renderComponent(<Driver onClose={onClose} />, {
    width: 110,
    height: 36,
    providers: { kv: true, dialog: true },
  })
}

async function sendKey(h: Awaited<ReturnType<typeof mountSettings>>, key: string) {
  act(() => {
    if (key === "return") h.mockInput.pressEnter()
    else if (key === "escape") h.mockInput.pressEscape()
    else h.mockInput.pressKey(key)
  })
  if (key === "escape") await settle()
  return h.frame()
}

async function sendText(h: Awaited<ReturnType<typeof mountSettings>>, text: string) {
  await act(async () => {
    await h.mockInput.typeText(text)
  })
  return h.frame()
}

describe("SettingsDialog search", () => {
  test("pressing / searches across sections and Enter jumps directly to the matching row", async () => {
    const h = await mountSettings()
    expect(await h.frame()).toContain("/ Search settings")

    await sendKey(h, "/")
    const resultsFrame = await sendText(h, "reload settings")
    expect(resultsFrame).toContain("Search results")
    expect(resultsFrame).toContain("Reload settings")
    expect(resultsFrame).toContain("Dev")

    // Pressing Enter exits search, switches to Dev, and lands the body cursor on Reload settings.
    const landed = await sendKey(h, "return")
    expect(landed).toContain("[enter] Reload")
    expect(landed).not.toContain("Search results")

    // Pressing Enter again activates the landed row directly (proof the body cursor landed on it).
    const activated = await sendKey(h, "return")
    expect(activated).toContain("state.json")
  })

  test("typing q stays in search and Esc cancels search before closing Settings", async () => {
    let closed = 0
    const h = await mountSettings(() => {
      closed++
    })

    await sendKey(h, "/")
    const emptyFrame = await sendText(h, "qqqnotfound")
    expect(closed).toBe(0)
    expect(emptyFrame).toContain('No settings match "qqqnotfound"')

    // First Esc leaves search without closing the Settings page.
    await sendKey(h, "escape")
    await waitForFrameText(h.frame, "/ Search settings")
    expect(closed).toBe(0)

    // Second Esc closes Settings as usual.
    await sendKey(h, "escape")
    expect(closed).toBe(1)
  })
})
