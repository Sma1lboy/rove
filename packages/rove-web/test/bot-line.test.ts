import { afterAll, expect, test } from "bun:test"
import type { RowStatus, TaskRow } from "rove-bridge/protocol"
import { botLine, botStateLabel } from "../src/bots/bots.ts"
import { locale } from "../src/i18n/index.ts"

const was = locale.get()
afterAll(() => locale.set(was))

const bot = (status: Partial<RowStatus> | undefined, extra: Partial<TaskRow> = {}) =>
  ({ id: "B1", connector: "bot", status: "active", rowStatus: status && { since: 1, ...status }, ...extra }) as TaskRow
const said = { botSaid: { text: "The deploy is green.", fresh: true as const } }

test("a bot's sidebar line says replying or waiting for you, else what was last said, never done or idle", () => {
  locale.set("zh")
  expect(botLine(bot({ kind: "running" }, said))).toMatchObject({ kind: "working", text: "正在回复…" })
  expect(botLine(bot({ kind: "needs-input" }, said))).toMatchObject({ kind: "waiting", text: "等你回复" })
  expect(botLine(bot({ kind: "idle" }, said), 2)).toMatchObject({ kind: "waiting", text: "等你回复" })
  expect(botLine(bot({ kind: "unseen" }, said))).toMatchObject({
    kind: "said",
    text: "The deploy is green.",
    unread: true,
  })
  expect(botLine(bot({ kind: "idle" }, said))).toMatchObject({ kind: "said", unread: false })
  expect(botLine(bot({ kind: "idle" }, { botSaid: { text: "and?", from: "you" } }))).toMatchObject({ text: "你：and?" })
  expect(botLine(bot({ kind: "idle" }))).toMatchObject({ kind: "none", text: "", unread: false })
  locale.set("en")
  expect(botLine(bot({ kind: "running" })).text).toBe("Replying…")
})

test("a check-in or a /clear makes no state of its own: no replying, no dot without a new reply", () => {
  expect(botLine(bot({ kind: "running" }, { botSaid: { text: "old", quiet: true } }))).toMatchObject({ kind: "said" })
  expect(botLine(bot({ kind: "unseen" }, { botSaid: { text: "old", quiet: true } })).unread).toBe(false)
  expect(botLine(bot({ kind: "unseen" })).unread).toBe(false)
})

test("a failure keeps the preview and says what happened in people's words; deleting is not replying", () => {
  locale.set("zh")
  const dead = botLine(bot({ kind: "attention", reason: "dead" }, said))
  expect(dead).toMatchObject({ kind: "said", text: "The deploy is green." })
  expect(dead.trouble).toBe("它停下来了，发条消息会重新启动。")
  expect(botLine(bot({ kind: "attention", reason: "error" })).trouble).toBe("上一条没能回复。")
  expect(botStateLabel(bot({ kind: "busy", reason: "deleting" }))).toBe("正在删除")
  expect(botLine(bot({ kind: "busy", reason: "deleting" }, said)).kind).toBe("said")
  expect(botStateLabel(bot({ kind: "idle" }, said))).toBe("")
})

test("a bot's line is its description, beside replying or waiting, and gives way only to a new reply", () => {
  locale.set("zh")
  const about = { ...said, botAbout: { text: "盯着 iOS 发布", source: "auto" as const } }
  expect(botLine(bot({ kind: "idle" }, about))).toMatchObject({ kind: "about", text: "盯着 iOS 发布" })
  expect(botLine(bot({ kind: "running" }, about))).toMatchObject({ text: "正在回复…", about: "盯着 iOS 发布" })
  expect(botLine(bot({ kind: "unseen" }, about))).toMatchObject({ kind: "said", text: "The deploy is green." })
})
