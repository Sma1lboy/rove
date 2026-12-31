import { expect, test } from "bun:test"
import { newLook } from "@sma1lboy/rove-core/bots/look.ts"
import { OWNER_LOOK } from "../src/bots/bot-owner.tsx"
import { ROLES, ROLE_IDS, botOp, botRequest, botStart, roleLooks, roleStart } from "../src/bots/bot-start.ts"
import type { BotLook } from "../src/bots/bots.ts"
import { locale, t } from "../src/i18n/index.ts"

test("a bot made with a purpose is sent it once and is not told to ask for it again", () => {
  for (const lang of ["en", "zh"] as const) {
    locale.set(lang)
    for (const role of ROLE_IDS) {
      const start = botStart(role, [])
      const sent = botRequest({ ...start, look: start.look ?? {} })
      expect(sent).toMatchObject({ name: t(`bots.role_${role}`), prompt: t(`bots.roleFor_${role}`) })
      expect(sent.hello).toBe(`[wake] ${t("bots.wakeBriefed")}`)
      expect(String(sent.hello).length).toBeLessThanOrEqual(400)
    }
    expect(botRequest({ name: " Ledger ", purpose: "  Track my bills. ", look: {} })).toMatchObject({
      name: "Ledger",
      prompt: "Track my bills.",
      hello: `[wake] ${t("bots.wakeBriefed")}`,
    })
    const blank = botRequest({ name: "Scout", purpose: " ", look: {} })
    expect(blank).not.toHaveProperty("prompt")
    expect(blank.hello).toBe(`[wake] ${t("bots.wake")}`)
    expect(botRequest("rove")).toEqual({ template: "rove", hello: `[wake] ${t("bots.wakeRove")}` })
  }
  locale.set("en")
})

test("the Rove bot is asked for examples of someone without a terminal, with none of a programmer's words in them", () => {
  for (const lang of ["en", "zh"] as const) {
    locale.set(lang)
    const hello = String(botRequest("rove").hello)
    const examples = [...hello.matchAll(/“(.+?)[,，]?”|「(.+?)」/g)].map(([, en, zh]) => en ?? zh ?? "").slice(0, 3)
    expect(examples).toHaveLength(3)
    for (const example of examples) expect(example).not.toMatch(/[/`<>]|rove|worker|repo|仓库|path|路径/i)
    expect(hello.length).toBeLessThanOrEqual(400)
  }
  locale.set("en")
})

test("every ready-made look is built from parts a new bot may have", () => {
  for (const look of [...Object.values(ROLES), OWNER_LOOK, ...roleLooks(20, [])]) expect(newLook(look)).toEqual(look)
})

test("a second bot from the same role gets its own name", () => {
  locale.set("en")
  expect(botStart("prs", ["PR Watch", "PR Watch 2"]).name).toBe("PR Watch 3")
  expect(botStart("own", ["PR Watch"])).toEqual({ name: "", purpose: "" })
})

test("only a bot whose check-ins were switched off in the dialog asks for that, so the default stays as it was", () => {
  locale.set("en")
  const draft = { name: "Scout", purpose: "", look: {} }
  expect(botRequest(draft)).not.toHaveProperty("checkins")
  expect(botRequest(draft, true)).not.toHaveProperty("checkins")
  expect(botRequest(draft, false)).toMatchObject({ name: "Scout", checkins: false })
  expect(botRequest("rove", false)).toMatchObject({ template: "rove", checkins: false })
})

test("a bot started from a personal role takes its purpose, a name no bot has and the look its row showed, which no bot and no other role wears", () => {
  locale.set("en")
  const role = { id: "r1", name: "Release notes", purpose: "Write release notes." }
  const worn = [{ shape: "circle", color: "#8b5e3c" }] as const
  const [look, other] = roleLooks(2, worn)
  expect(look?.shape).not.toBe("circle")
  expect(look?.color).not.toBe("#8b5e3c")
  expect(other?.shape).not.toBe(look?.shape)
  expect(other?.color).not.toBe(look?.color)
  expect(roleLooks(2, worn)).toEqual([look, other])
  const first = roleStart(role, [], look as BotLook)
  expect(first).toMatchObject({ name: "Release notes", purpose: "Write release notes." })
  expect(first.look).toEqual(look as BotLook)
  expect(roleStart(role, ["release notes", "Release notes 2"], other as BotLook).name).toBe("Release notes 3")
})

test("asking first is its own request, so a bridge that does not know it creates nothing", () => {
  expect(botOp(false)).toBe("bots.create")
  expect(botOp(true)).toBe("bots.createAsking")
})
