import { afterEach, expect, test } from "bun:test"
import { sendGreeting } from "../src/bot-welcome.ts"
import type { AppModel } from "../src/model.ts"
import { toasts } from "../src/ui.ts"

afterEach(() => toasts.set([]))

test("an unconfirmed first message can be retried once without recreating the bot", async () => {
  const calls: unknown[] = []
  const client = {
    async request(op: string, args: unknown) {
      calls.push({ op, args })
      return { delivered: calls.length > 1 }
    },
  }
  await sendGreeting({ client } as unknown as AppModel, "T-NEW", "Scout", "[wake] hello")
  expect(calls).toEqual([{ op: "tab.send", args: { taskId: "T-NEW", prompt: "[wake] hello" } }])
  const retry = toasts.get().at(-1)?.action
  retry?.run()
  retry?.run()
  expect(calls).toEqual([calls[0], calls[0]])
})

test("queued greetings do not offer another send", async () => {
  const client = { request: async () => ({ queued: true, delivered: false }) }
  await sendGreeting({ client } as unknown as AppModel, "T-NEW", "Scout", "[wake] hello")
  expect(toasts.get()).toHaveLength(0)
})
