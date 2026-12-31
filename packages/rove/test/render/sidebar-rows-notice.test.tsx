/** @jsxImportSource @opentui/react */

import { afterAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SIDEBAR_ROWS_KEY } from "@sma1lboy/rove-core/state/sidebar/sidebar-rows.ts"
import { type KVContext, useKV } from "../../src/tui-react/context/kv"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { useSidebarRowsNotice } from "../../src/tui-react/workspace/sidebar/sidebar-rows-notice"
import { act, renderComponent, settle, waitForFrameText } from "./harness"

const savedHome = process.env.ROVE_HOME_DIR
afterAll(() => {
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
})

let kv: KVContext | undefined
function Host(props: { freshInstall: boolean }) {
  kv = useKV()
  useSidebarRowsNotice({ dialog: useDialog(), kv, freshInstall: props.freshInstall, blocked: false })
  return <text>workspace</text>
}

function freshHome(state: Record<string, unknown>): void {
  const home = mkdtempSync(join(tmpdir(), "rove-rows-notice-"))
  process.env.ROVE_HOME_DIR = home
  mkdirSync(join(home, ".config", "rove"), { recursive: true })
  writeFileSync(join(home, ".config", "rove", "state.json"), JSON.stringify(state))
}

test("an existing user is asked once with a before/after preview, and switching back keeps one-line rows", async () => {
  freshHome({})
  const h = await renderComponent(<Host freshInstall={false} />, {
    width: 100,
    height: 40,
    providers: { kv: true, dialog: true },
  })
  const shown = await waitForFrameText(h.frame, "Sidebar rows now take two lines")
  expect(shown).toContain("Before")
  expect(shown).toContain("Switch back to one line")
  act(() => h.mockInput.pressKey("right"))
  act(() => h.mockInput.pressEnter())
  await settle()
  expect(kv?.get(SIDEBAR_ROWS_KEY, undefined)).toBe("single")
  expect(await h.frame()).not.toContain("Sidebar rows now take two lines")
  h.destroy()
})

test("a fresh install gets two-line rows without the notice", async () => {
  freshHome({})
  const h = await renderComponent(<Host freshInstall={true} />, {
    width: 100,
    height: 40,
    providers: { kv: true, dialog: true },
  })
  await settle()
  expect(await h.frame()).not.toContain("Sidebar rows now take two lines")
  expect(kv?.get(SIDEBAR_ROWS_KEY, undefined)).toBe("twoLine")
  h.destroy()
})

test("a fresh install that quits while the welcome is still open gets two-line rows, not the notice next time", async () => {
  freshHome({})
  function Blocked() {
    kv = useKV()
    useSidebarRowsNotice({ dialog: useDialog(), kv, freshInstall: true, blocked: true })
    return <text>workspace</text>
  }
  const first = await renderComponent(<Blocked />, { width: 100, height: 40, providers: { kv: true, dialog: true } })
  await settle()
  first.destroy()
  const next = await renderComponent(<Host freshInstall={false} />, {
    width: 100,
    height: 40,
    providers: { kv: true, dialog: true },
  })
  await settle()
  expect(await next.frame()).not.toContain("Sidebar rows now take two lines")
  expect(kv?.get(SIDEBAR_ROWS_KEY, undefined)).toBe("twoLine")
  next.destroy()
})
