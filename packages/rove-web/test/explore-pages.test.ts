import { expect, test } from "bun:test"
import { roleToTry } from "../src/bots/bot-start.ts"
import { CONNECTOR_ROWS, connectorOf, firstConnector, groupConnectors } from "../src/connectors/connector-groups.ts"
import { locale } from "../src/i18n/index.ts"
import { hasFlow } from "../src/mods/mod-market.tsx"
import { manifestUrl } from "../src/settings/settings-mods.tsx"

const groups = (on: Parameters<typeof groupConnectors>[1]) =>
  Object.fromEntries(groupConnectors(CONNECTOR_ROWS, on).map((group) => [group.id, group.items]))

test("connections that are on lead, the next two are known to be off, and an unread one is never suggested", () => {
  expect(groups({})).toEqual({
    start: ["github", "phone", "lark", "weixin"],
    more: ["e2b", "daytona", "machines", "inbox", "mcp"],
  })
  expect(groups({ github: true, phone: null, lark: false, weixin: false, e2b: false, daytona: false })).toEqual({
    connected: ["github"],
    next: ["lark", "weixin"],
    more: ["phone", "e2b", "daytona", "machines", "inbox", "mcp"],
  })
})

test("the phone is picked first only when GitHub is on and no device is paired", () => {
  expect(firstConnector({ github: true, phone: false })).toBe("phone")
  expect(firstConnector({ github: true, phone: null })).toBe("github")
  expect(firstConnector({ github: true, phone: true })).toBe("github")
  expect(firstConnector({ github: false, phone: false })).toBe("github")
})

test("a link to a connector opens its row, and the old chat link opens Lark", () => {
  expect(connectorOf("e2b")).toBe("e2b")
  expect(connectorOf("daytona")).toBe("daytona")
  expect(connectorOf("chat")).toBe("lark")
  expect(connectorOf("nope")).toBeUndefined()
})

test("the suggested role is the first one no bot is named after", () => {
  locale.set("en")
  expect(roleToTry([])).toBe("brief")
  expect(roleToTry([" daily brief ", "Alfred"])).toBe("prs")
  expect(roleToTry(["Daily Brief", "PR Watch", "Reviewer", "Researcher"])).toBeUndefined()
})

test("a mod's manifest link points into its folder, and a spec that names no repo has none", () => {
  expect(manifestUrl("acme/tools")).toBe("https://github.com/acme/tools/blob/HEAD/rove-mod.toml")
  expect(manifestUrl("acme/tools/x y")).toBe("https://github.com/acme/tools/blob/HEAD/x%20y/rove-mod.toml")
  expect(manifestUrl("acme")).toBeNull()
  expect(manifestUrl("acme/tools//x")).toBeNull()
})

test("GitHub Flow counts as installed by its id", () => {
  expect(hasFlow([{ id: "rove.github-flow" }])).toBe(true)
  expect(hasFlow([{ id: "rove.notes" }])).toBe(false)
  expect(hasFlow(undefined)).toBe(false)
})
