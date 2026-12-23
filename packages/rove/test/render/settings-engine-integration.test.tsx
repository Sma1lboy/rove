/** @jsxImportSource @opentui/react */

import { afterAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, sep } from "node:path"
import { identifiableEngineIds } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { createEngineHookAdapter } from "@sma1lboy/rove-core/engine/hooks/hook-adapter.ts"
import { engineSkillDir } from "@sma1lboy/rove-core/lib/node/skill-install.ts"
import { SettingsDialog } from "../../src/tui-react/component/settings-dialog"
import { useKV } from "../../src/tui-react/context/kv"
import { act, openSettingsSection, renderComponent, waitForFrameText } from "./harness"

const NOOP = (): void => {}

function Driver() {
  const kv = useKV()
  return <SettingsDialog kv={kv} onClose={NOOP} />
}

const launchHome = homedir()
const savedEnv = ["ROVE_HOME_DIR", "HOME", "USERPROFILE"].map((key) => [key, process.env[key]] as const)
afterAll(() => {
  for (const [key, value] of savedEnv) {
    if (value === undefined) Reflect.deleteProperty(process.env, key)
    else process.env[key] = value
  }
})

function isolateVendorHomes(tag: string): string {
  const home = mkdtempSync(join(tmpdir(), tag))
  process.env.ROVE_HOME_DIR = home
  process.env.HOME = home
  process.env.USERPROFILE = home
  return home
}

test("under the test runner every engine keeps its hooks and skill in a throwaway home", () => {
  const home = process.env.HOME as string
  expect(home).not.toBe(launchHome)
  const paths = identifiableEngineIds().flatMap((vendor) => [
    createEngineHookAdapter(vendor).globalSettingsPath(),
    engineSkillDir(vendor) ?? "",
  ])
  expect(paths.filter((path) => path !== "" && !path.startsWith(home + sep))).toEqual([])
})

test("an engine config written by an older Rove reads outdated, and the install row fixes it", async () => {
  const claudeDir = join(isolateVendorHomes("rove-engine-integration-"), ".claude")
  const settings = join(claudeDir, "settings.json")
  mkdirSync(claudeDir, { recursive: true })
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
  const press = (key: string): void => act(() => mockInput.pressKey(key))

  await openSettingsSection({ frame, mockInput }, "engines")
  press("l")
  for (let i = 0; i < 4; i++) press("k")
  await waitForFrameText(async () => ((await frame()).includes("Checking…") ? "" : "probed"), "probed")
  await waitForFrameText(frame, "Hooks are outdated")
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
  await openSettingsSection({ frame, mockInput }, "engines")
  act(() => mockInput.pressKey("l"))

  const text = await frame()
  expect(text).toContain("No screen rules")
  expect(text).toContain("turn-complete markers")
})
