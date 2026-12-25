import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../src/bot-avatar.tsx"
import { BODY_COLORS, DEALT_FACES, HAIR_SHAPE, SHAPE_IDS, plushOf } from "../src/bots/bot-plush.ts"
import { NAP_MS, botPose } from "../src/bots/bots.ts"

test("a look saved before the plush avatars keeps its colour and turns each head into one shape of its own", () => {
  const shapes = Object.keys(HAIR_SHAPE).map((hair) => plushOf("b1", { hair, color: "#E9E9EE", acc: ["scarf"] }))
  expect(new Set(shapes.map((it) => it.shape)).size).toBe(14)
  expect(new Set(shapes.map((it) => it.shape))).toEqual(new Set(SHAPE_IDS))
  expect(shapes.every((it) => it.color === "#e9e9ee" && it.character === undefined)).toBe(true)
  expect(plushOf("b1", { hair: "pony" }).shape).toBe("capsule")
  expect(plushOf("b1", { hair: "helmet" }).shape).toBe("square")
})

test("a new look wins over the old fields, and values Rove does not know fall back instead of breaking", () => {
  expect(plushOf("b1", { hair: "pony", shape: "ghost", face: "shy", color: "#3b93f0" })).toEqual({
    shape: "ghost",
    color: "#3b93f0",
    face: "shy",
  })
  expect(plushOf("b1", { character: "nexo" }).character).toBe("nexo")
  const odd = plushOf("b1", { hair: "future", shape: "blob", face: "smug", character: "nobody", color: "red" })
  expect(odd).toEqual(plushOf("b1"))
})

test("a bot with no look gets one shape, colour and face from its id, the same wherever it is drawn", () => {
  const yuzu = plushOf("/home/me/.rove/bots/yuzu")
  expect(plushOf("yuzu")).toEqual(yuzu)
  expect(plushOf("C:\\Users\\me\\.rove\\bots\\yuzu\\")).toEqual(yuzu)
  const many = Array.from({ length: 60 }, (_, i) => plushOf(`bot-${i}`))
  expect(many.every((it) => BODY_COLORS.includes(it.color))).toBe(true)
  expect(BODY_COLORS).not.toContain("#0a0a0c")
  expect(BODY_COLORS).not.toContain("#f1efe9")
  expect(BODY_COLORS).not.toContain("#a3a3a3")
  expect(new Set(many.map((it) => it.shape)).size).toBeGreaterThan(8)
  expect(new Set(many.map((it) => it.color)).size).toBeGreaterThan(5)
  expect(plushOf("/home/me/.rove/bots/rove").character).toBe("nexo")
})

const row = (rowStatus: object | undefined, more: object = {}): TaskRow =>
  ({ id: "T", repo: "/bots/b1", status: "in_progress", rowStatus, ...more }) as unknown as TaskRow

test("the six things a bot can be doing each get a pose", () => {
  expect(botPose(row(undefined))).toBe("idle")
  expect(botPose(row({ kind: "running" }))).toBe("working")
  expect(botPose(row({ kind: "running" }, { botSaid: { text: "", quiet: true } }))).toBe("idle")
  expect(botPose(row({ kind: "needs-input" }))).toBe("waiting")
  expect(botPose(row(undefined), 1)).toBe("waiting")
  expect(botPose(row({ kind: "unseen" }))).toBe("done")
  expect(botPose(row({ kind: "attention", reason: "error" }))).toBe("failed")
  expect(botPose(row({ kind: "attention", reason: "dead" }))).toBe("failed")
  expect(botPose(row(undefined, { status: "error" }))).toBe("failed")
  expect(botPose(row({ kind: "attention", reason: "rate_limited", autoResumes: true }))).toBe("asleep")
  expect(botPose(row({ kind: "attention", reason: "rate_limited" }))).toBe("failed")
  expect(botPose(row({ kind: "attention", reason: "error" }), 1)).toBe("waiting")
})

const show = (action: Parameters<typeof BotAvatar>[0]["action"], images: Record<string, string> = {}) =>
  renderToStaticMarkup(<BotAvatar task={{ repo: "b1" }} action={action} className="size-8" face={{ images }} />)
const badged = (html: string): boolean => html.includes("tabler-icon")

test("a plush face carries a badge only when the owner has to act", () => {
  for (const pose of ["idle", "working", "done", "asleep"] as const) {
    expect(show(pose)).toContain(`data-bot-pose="${pose}"`)
    expect(badged(show(pose))).toBe(false)
  }
  expect(show("waiting")).toContain("tabler-icon-question-mark")
  expect(show("failed")).toContain("tabler-icon-exclamation-mark")
  expect(show("idle")).toContain("<svg")
})

test("a bot's own pictures come first and keep their badges", () => {
  const own = show("working", { idle: "/own.png", working: "/busy.png" })
  expect(own).toContain("/busy.png")
  expect(own).not.toContain("<svg")
  const one = show("working", { idle: "/own.png" })
  expect(one).toContain("/own.png")
  expect(one).toContain("tabler-icon-device-laptop")
  expect(show("idle", { idle: "/own.png" })).not.toContain("<svg")
  expect(show("failed", { idle: "/own.png" })).toContain("tabler-icon-exclamation-mark")
  expect(show("asleep", { idle: "/own.png" })).toContain("tabler-icon-zzz")
})

test("the same shape and color wear the same friendly face under any name", () => {
  for (const shape of SHAPE_IDS)
    for (const color of BODY_COLORS) {
      const { face } = plushOf("draft", { shape, color })
      expect(DEALT_FACES).toContain(face as (typeof DEALT_FACES)[number])
      expect(plushOf("saved", { shape, color }).face).toBe(face)
    }
})

test("a bot idle for a while falls asleep; one just made, just back or without a known time does not", () => {
  const now = Date.now()
  const pose = (since: number, createdAt?: string, action: "idle" | "done" | undefined = "idle") =>
    /data-bot-pose="(\w+)"/.exec(
      renderToStaticMarkup(
        <BotAvatar
          task={{ repo: "b1", rowStatus: { kind: "idle", since }, createdAt }}
          action={action}
          className="size-8"
        />,
      ),
    )?.[1]
  expect(pose(now - NAP_MS - 1)).toBe("asleep")
  expect(pose(now - NAP_MS + 60_000)).toBe("idle")
  expect(pose(0)).toBe("idle")
  expect(pose(0, new Date(now).toISOString())).toBe("idle")
  expect(pose(0, new Date(now - NAP_MS - 1).toISOString())).toBe("asleep")
  expect(pose(now - NAP_MS - 1, undefined, "done")).toBe("done")
})

test("a bot's own art can draw every state", () => {
  expect(show("failed", { idle: "/own.png", failed: "/oops.png" })).toContain("/oops.png")
  expect(show("asleep", { idle: "/own.png", asleep: "/zzz.png" })).toContain("/zzz.png")
})
