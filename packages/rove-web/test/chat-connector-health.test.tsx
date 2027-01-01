import { expect, test } from "bun:test"
import type { ConnectorHealth } from "@sma1lboy/rove-core/connectors/health.ts"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { BotPanel } from "../src/bots/bot-panel.tsx"
import type { BridgeClient } from "../src/bridge.ts"
import { useChatsDown, watchChatConnectors } from "../src/connectors/chat-health.ts"
import { ConnectorsView } from "../src/connectors/connectors-view.tsx"
import { locale } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { ChatConnector } from "../src/settings/settings-chat-connectors.tsx"
import { createStore } from "../src/store.ts"
import { NavDot } from "../src/ui/rail/rail-nav.tsx"

function setup(first: ConnectorHealth) {
  let health = first
  const pushes = new Map<string, (data: unknown) => void>()
  const client = {
    conn: createStore({ state: "open", hello: null, failures: 0 }),
    onOpen: (run: () => void) => {
      run()
      return () => {}
    },
    on: (event: string, run: (data: unknown) => void) => {
      pushes.set(event, run)
      return () => pushes.delete(event)
    },
    request: async () => ({
      connectors: [{ id: "lark", connected: true, account: "Team", botTaskId: "B1", botName: "Scout", health }],
    }),
  } as unknown as BridgeClient
  const task = { id: "B1", label: "Scout", repo: "/r" } as TaskRow
  const model = { tasks: createStore({ tasks: [task], gates: [] }), client } as unknown as AppModel
  const Rail = () => {
    const down = useChatsDown(client)
    return down && <NavDot label={down} />
  }
  const page = () =>
    renderToStaticMarkup(
      <>
        <ChatConnector model={model} id="lark" />
        <BotPanel model={model} task={task} />
        <Rail />
      </>,
    )
  const push = async (next: ConnectorHealth) => {
    health = next
    pushes.get("connectors")?.({})
    await new Promise((r) => setTimeout(r, 0))
  }
  return { client, model, page, push }
}

test("a chat app that stopped receiving says so on its card, in the bot's panel and as a named dot in the rail, until a push clears it", async () => {
  locale.set("en")
  const { client, model, page, push } = setup({ state: "receiving" })
  const stop = watchChatConnectors(client)
  await new Promise((r) => setTimeout(r, 0))
  expect(page()).toContain("Receiving messages")

  await push({ state: "down", fault: "keychain" })
  const down = page()
  expect(down.match(/Not receiving messages/g)?.length).toBeGreaterThanOrEqual(3)
  expect(down).toContain("lark-cli config keychain-downgrade")
  expect(down).not.toContain("Answers here")
  expect(down).toMatch(/role="img" aria-label="Lark: Not receiving messages"[^>]*><\/span>/)

  expect(renderToStaticMarkup(<ConnectorsView model={model} />)).toContain("keychain-downgrade")

  await push({ state: "receiving" })
  expect(page()).not.toContain("Not receiving")
  stop()
})
