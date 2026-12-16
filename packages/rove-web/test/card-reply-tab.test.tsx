import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { type CardHost, CardHostFor, useCardHost } from "../src/cards/card-host.tsx"
import type { AppModel } from "../src/model.ts"
import { outbox } from "../src/transcript/outbox.tsx"

test("a deferred card reply stays on its original tab and rejects unconfirmed delivery", async () => {
  const task = { id: "BOT", title: "Scout", connector: "bot" } as TaskRow
  const targets: string[] = []
  const model = {
    tasks: { get: () => ({ tasks: [task] }) },
    tabs: { get: () => ({ BOT: [{ id: "tab-1", kind: "engine" }] }) },
    client: {
      request: async (_: string, { tabId }: { tabId: string }) => {
        targets.push(tabId)
        return { delivered: false, reason: "not confirmed" }
      },
    },
  } as unknown as AppModel
  const hosts: (CardHost | null)[] = []
  function ReadHost() {
    hosts.push(useCardHost())
    return null
  }
  const before = outbox.get()
  try {
    for (const tabId of ["tab-2", "tab-1", undefined]) {
      renderToStaticMarkup(
        <CardHostFor model={model} task={task} tabId={tabId}>
          <ReadHost />
        </CardHostFor>,
      )
    }
    await expect(hosts[0]?.send("declined")).rejects.toThrow("not confirmed")
    await expect(hosts[2]?.send("hello")).rejects.toThrow("not confirmed")
    expect(targets).toEqual(["tab-2", "tab-1"])
    expect(outbox.get()["BOT/tab-2"]?.[0]?.failed).toBeTruthy()
  } finally {
    outbox.set(before)
  }
})
