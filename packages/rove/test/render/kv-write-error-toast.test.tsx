/** @jsxImportSource @opentui/react */

import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { useKV } from "../../src/tui-react/context/kv"
import { KvWriteErrorToasts } from "../../src/tui-react/context/kv-write-error-toasts"
import { useNotifications } from "../../src/tui-react/context/notifications"
import { act, renderComponent } from "./harness"

let home: string
let savedHome: string | undefined

beforeAll(() => {
  savedHome = process.env.ROVE_HOME_DIR
  home = mkdtempSync(join(tmpdir(), "rove-kv-toast-"))
  process.env.ROVE_HOME_DIR = home
  mkdirSync(join(home, ".config", "rove", "state.json.lock"), { recursive: true })
})

afterAll(() => {
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
  rmSync(home, { recursive: true, force: true })
})

let failWrite: () => void = () => {}

function Probe() {
  const kv = useKV()
  const { toasts } = useNotifications()
  failWrite = () => {
    kv.set("activeTheme", "tokyonight")
    kv.flush()
  }
  const toast = toasts[0]
  return <text>{toast ? `${toast.kind}|${toast.title}|${toast.body ?? ""}` : "no-toast"}</text>
}

test("a flush that cannot reach state.json surfaces as an error toast naming the file", async () => {
  const { frame } = await renderComponent(
    <>
      <KvWriteErrorToasts />
      <Probe />
    </>,
    { width: 100, height: 6, providers: { kv: true, notifications: true } },
  )
  expect(await frame()).toContain("no-toast")

  await act(async () => {
    failWrite()
  })

  const text = await frame()
  expect(text).toContain("error|Settings were not saved")
  expect(text.replace(/\s/g, "")).toContain("state.json")
  expect(text).toContain("activeTheme")
})
