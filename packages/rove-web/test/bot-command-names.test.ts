import { afterEach, expect, test } from "bun:test"
import { locale } from "../src/i18n/index.ts"
import { roveApiBrief } from "../src/mods/rove-api-brief.ts"

const registry = (path: string): Promise<Record<string, unknown>> => import(path)
const { API_VERBS } = (await registry("@sma1lboy/rove-api/cli/api/verbs/verbs.ts")) as { API_VERBS: readonly string[] }
const { SUBCOMMAND_VERBS } = (await registry("@sma1lboy/rove-api/cli/subcommands.ts")) as {
  SUBCOMMAND_VERBS: Readonly<Record<string, readonly string[]>>
}

const needs: Record<string, string> = { "bot-create": "--name Scout", "bot-rename": "--name Scout" }
const say = (command: string) => roveApiBrief({ command }, () => undefined)?.summary ?? null

afterEach(() => locale.set("en"))

test.each(["en", "zh"] as const)("every rove api verb a bot can run reads as words of its own (%s)", (lang) => {
  locale.set(lang)
  const said = API_VERBS.map((verb) => [verb, say(`rove api ${verb} ${needs[verb] ?? ""}`)] as const)
  expect(said.filter(([, text]) => text === null || text.startsWith("rove.")).map(([verb]) => verb)).toEqual([])
  const shared = said.filter(([, text], i) => said.findIndex(([, other]) => other === text) !== i)
  expect(shared.map(([verb, text]) => `${verb}: ${text}`)).toEqual([])
})

test("every rove subcommand verb a bot might run reads as words, the channel ones included", () => {
  const missing = Object.entries(SUBCOMMAND_VERBS).flatMap(([sub, verbs]) =>
    verbs
      .filter((verb) => !(sub === "inbox" && verb === "token"))
      .filter((verb) => say(`rove ${sub} ${verb}`) === null)
      .map((verb) => `${sub} ${verb}`),
  )
  expect(missing).toEqual([])
  for (const verb of ["add --name rss", "list", "bind A B --bot self", "unbind A", "issue A", "revoke A"])
    expect(say(`rove inbox token ${verb}`)).not.toBeNull()
})
