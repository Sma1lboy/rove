import { afterEach, expect, test } from "bun:test"
import { useGroupActions } from "../src/bots/bot-group-actions.tsx"
import { t } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { toasts } from "../src/ui.ts"

const noop = () => {}

const message = {
  ref: "1",
  seq: 1,
  who: { taskId: "W1", name: "Worker" },
  ask: { id: "a1", title: "Which?", question: false, body: [], options: [] },
  state: "said",
  text: "?",
} as never

function actions(request: (op: string) => Promise<unknown>) {
  const model = { client: { request } } as unknown as AppModel
  return useGroupActions({
    model,
    id: "g1",
    group: undefined,
    board: undefined,
    names: new Map(),
    locale: "en",
    sheetSide: false,
    field: { current: null },
    setTab: noop,
    setThread: noop,
    setSheet: noop,
    setReply: noop,
    setMarked: noop,
    side: noop,
    reveal: async () => {},
    reloadRead: noop,
    reloadBoard: noop,
    reloadHistoryAt: async () => {},
  })
}

afterEach(() => toasts.set([]))

test("answering a group question returns the refusal and says the question is gone", async () => {
  const refused = new Error("gone")
  const { act } = actions(async () => {
    throw refused
  })
  const going = act.answer?.(message, "yes")
  expect(going).toBeInstanceOf(Promise)
  await expect(going as Promise<unknown>).rejects.toBe(refused)
  expect(toasts.get().map((item) => item.text)).toContain(t("bots.answerGone"))
})
