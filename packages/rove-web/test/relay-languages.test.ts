import { expect, test } from "bun:test"
import { relayLanguages } from "../scripts/relay-languages.ts"

test("the relay page carries common languages only", () => {
  const list = "/x/node_modules/@codemirror/language-data/dist/index.js"
  expect(relayLanguages.resolveId("@codemirror/lang-python", list)).toBeUndefined()
  expect(relayLanguages.resolveId("@codemirror/language", list)).toBeUndefined()
  const out = relayLanguages.resolveId("@codemirror/lang-php", list)
  expect(relayLanguages.load(out ?? "")).toContain("exports")
  expect(relayLanguages.resolveId("@codemirror/lang-php", "/x/src/other.ts")).toBeUndefined()
})
