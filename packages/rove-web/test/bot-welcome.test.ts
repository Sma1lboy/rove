import { afterEach, expect, test } from "bun:test"
import { offerGreetingRetry } from "../src/bot-welcome.ts"
import type { AppModel } from "../src/model.ts"
import { toasts } from "../src/ui.ts"

afterEach(() => toasts.set([]))

test("an unconfirmed first message can be retried once without recreating the bot", () => {
  const calls: unknown[] = []
  const client = {
    async request(op: string, args: unknown) {
      calls.push({ op, args })
      return { delivered: true }
    },
  }
  offerGreetingRetry({ client } as unknown as AppModel, "T-NEW", "Scout", "[wake] hello")
  expect(calls).toHaveLength(0)
  const retry = toasts.get().at(-1)?.action
  retry?.run()
  retry?.run()
  expect(calls).toEqual([{ op: "tab.send", args: { taskId: "T-NEW", prompt: "[wake] hello" } }])
})
