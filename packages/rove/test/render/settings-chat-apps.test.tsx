/** @jsxImportSource @opentui/react */

import { afterAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ConnectorHealthMap } from "@sma1lboy/rove-core/connectors/health.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { ConnectorSettingsSection } from "../../src/tui-react/component/settings-dialog/connectors/section"
import { useAccessor } from "../../src/tui-react/lib/use-accessor"
import { act, renderComponent, waitForFrameText } from "./harness"

const savedHome = process.env.ROVE_HOME_DIR
afterAll(() => {
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
})

const health = createStateCell<ConnectorHealthMap | null>({ lark: { state: "down", fault: "keychain" } })
const Driver = () => <ConnectorSettingsSection health={useAccessor(health)} />

test("a chat app that receives nothing says why and what to run, then changes by itself", async () => {
  const home = mkdtempSync(join(tmpdir(), "rove-chat-apps-"))
  process.env.ROVE_HOME_DIR = home
  mkdirSync(join(home, ".rove", "lark"), { recursive: true })
  writeFileSync(join(home, ".rove", "lark", "config.json"), JSON.stringify({ botOpenId: "ou_bot", botName: "Team" }))

  const h = await renderComponent(<Driver />, { width: 90, height: 20, providers: { kv: true } })
  const down = await waitForFrameText(h.frame, "Not receiving messages")
  expect(down).toContain("Lark · Team")
  expect(down).toContain("lark-cli config keychain-downgrade")
  expect(down).toContain("Not set up. Run rove weixin login")

  act(() => health.set({ lark: { state: "receiving" } }))
  const up = await waitForFrameText(h.frame, "Receiving messages")
  expect(up).not.toContain("Not receiving")
  expect(up).not.toContain("keychain")
})
