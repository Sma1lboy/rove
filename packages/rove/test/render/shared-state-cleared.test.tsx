import { expect, test } from "bun:test"
import { configurePrefix, currentPrefixConfiguration } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import { modPageErrorState } from "@sma1lboy/rove-client/lib/page-errors.ts"
import {
  focusAccent,
  selectedTheme,
  setFocusAccent,
  setTheme,
  setThemeMode,
  setTransparentBackground,
  themeMode,
  transparentBackground,
} from "../../src/tui-react/context/theme"
import { resetRowStatusForTests, rowStatusCell } from "../../src/tui-react/workspace/sidebar/row-status-sync"
import { tabsByTask } from "../../src/tui-react/workspace/tabs/tabs-sync"
import "./harness"

const look = () => ({
  tabs: [...tabsByTask.keys()],
  rows: rowStatusCell.get(),
  theme: [selectedTheme("light"), selectedTheme("dark"), themeMode(), focusAccent(), transparentBackground()],
  prefix: currentPrefixConfiguration(),
  modErrors: modPageErrorState.get(),
})
const fresh = look()

test("a test may change the state every render test shares", () => {
  tabsByTask.set("t1", { tabs: [], activeId: "", nextOrdinal: 1 })
  resetRowStatusForTests({ t1: { task: { kind: "idle", since: 0 }, tabs: {} } })
  setTheme("light", "conductor")
  setTheme("dark", "conductor")
  setThemeMode("light")
  setFocusAccent("success")
  setTransparentBackground(false)
  configurePrefix({ key: "ctrl+b", timeoutMs: 100 })
  modPageErrorState.set([{ modId: "demo", pageId: "broken", message: "no page" }])
  const changed = look()
  for (const key of Object.keys(fresh) as (keyof typeof fresh)[]) expect(changed[key]).not.toEqual(fresh[key])
})

test("the next test starts from the defaults again", () => {
  expect(look()).toEqual(fresh)
})
