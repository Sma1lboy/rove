/** @jsxImportSource @opentui/react */

import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SettingsDialog } from "../../src/tui-react/component/settings-dialog"
import { useKV } from "../../src/tui-react/context/kv"
import { act, renderComponent, waitForFrameText } from "./harness"

const NOOP = (): void => {}

function Driver() {
  const kv = useKV()
  return <SettingsDialog kv={kv} onClose={NOOP} />
}

const VENDOR_ENV = [
  "ROVE_HOME_DIR",
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME",
  "COPILOT_HOME",
  "KIMI_CODE_HOME",
  "PI_CODING_AGENT_DIR",
] as const
const savedEnv = VENDOR_ENV.map((key) => [key, process.env[key]] as const)
afterAll(() => {
  for (const [key, value] of savedEnv) {
    if (value === undefined) Reflect.deleteProperty(process.env, key)
    else process.env[key] = value
  }
})

function isolateVendorHomes(tag: string): string {
  const home = mkdtempSync(join(tmpdir(), tag))
  process.env.ROVE_HOME_DIR = home
  process.env.CLAUDE_CONFIG_DIR = join(home, "claude")
  process.env.CODEX_HOME = join(home, "codex")
  process.env.COPILOT_HOME = join(home, "copilot")
  process.env.KIMI_CODE_HOME = join(home, "kimi")
  process.env.PI_CODING_AGENT_DIR = join(home, "pi-agent")
  return home
}

test("an engine config written by an older Rove reads outdated, and the install row fixes it", async () => {
  isolateVendorHomes("rove-engine-integration-")
  const claudeDir = process.env.CLAUDE_CONFIG_DIR as string
  const settings = join(claudeDir, "settings.json")
  require("node:fs").mkdirSync(claudeDir, { recursive: true })
  writeFileSync(
    settings,
    `${JSON.stringify(
      {
        model: "opus",
        hooks: { Stop: [{ hooks: [{ type: "command", command: "rove hook turn-complete --engine claude" }] }] },
      },
      null,
      2,
    )}\n`,
  )

  const { frame, mockInput } = await renderComponent(<Driver />, {
    width: 120,
    height: 44,
    providers: { kv: true, dialog: true },
  })
  const press = async (key: string): Promise<string> => {
    act(() => mockInput.pressKey(key))
    return await frame()
  }

  await press("j")
  await press("j")
  await press("l")
  await waitForFrameText(frame, "from an older version")

  await press("k")
  await press("k")
  await press("k")
  await press("k")
  act(() => mockInput.pressEnter())

  const after = await waitForFrameText(async () => readFileSync(settings, "utf8"), "--hook-version")
  expect((JSON.parse(after) as { model: string }).model).toBe("opus")
  await waitForFrameText(frame, "hooks are installed")
})

test("an engine with no hook adapter says so instead of reading as broken", async () => {
  isolateVendorHomes("rove-engine-integration-none-")
  const { frame, mockInput } = await renderComponent(<Driver />, {
    width: 120,
    height: 44,
    providers: { kv: true, dialog: true },
  })
  act(() => mockInput.pressKey("j"))
  act(() => mockInput.pressKey("j"))
  await frame()
  act(() => mockInput.pressKey("l"))

  const text = await frame()
  expect(text).toContain("No screen rules")
  expect(text).toContain("turn-complete markers")
})
