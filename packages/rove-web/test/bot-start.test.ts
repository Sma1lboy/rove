import { expect, test } from "bun:test"
import { ROLE_IDS, botRequest, botStart } from "../src/bot-start.ts"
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
