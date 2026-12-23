import { afterEach, beforeEach, expect, test } from "bun:test"
import { readForm } from "@sma1lboy/rove-core/lib/pure/form-draft.ts"
import { patchDraft } from "../src/terminal/composer/form-draft.ts"
import { getDraft, restoreDrafts, setDraft } from "../src/terminal/composer/term-drafts.ts"

const saved = globalThis.sessionStorage
const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  Object.assign(globalThis, {
    sessionStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    },
  })
  restoreDrafts()
})
afterEach(() => void Object.assign(globalThis, { sessionStorage: saved }))

interface Form {
  name: string
  prompt: string
  target?: { id: string }
}
const blank: Form = { name: "", prompt: "", target: { id: "T1" } }

test("a form comes back after a reload with only what was typed, over whatever the rest of it says now", () => {
  patchDraft("form/a", blank, { prompt: "every night" })
  patchDraft("form/a", blank, { target: undefined })
  restoreDrafts()
  expect(readForm(getDraft("form/a"), { ...blank, name: "renamed" })).toEqual({
    name: "renamed",
    prompt: "every night",
    target: undefined,
  })
  expect(readForm(getDraft("form/b"), blank)).toEqual(blank)
})

test("putting a form back as it was leaves nothing behind", () => {
  patchDraft("form/a", blank, { prompt: "x" })
  patchDraft("form/a", blank, { prompt: "" })
  expect(getDraft("form/a")).toBe("")
})

test("a draft that is not a form reads as untouched", () => {
  for (const text of ["{broken", '{"name":"x"}', "[4,null]"]) {
    setDraft("form/a", text)
    expect(readForm(getDraft("form/a"), blank)).toEqual(blank)
  }
})

test("text the last version kept under its own names moves into the shared store once", () => {
  kept.set("rove.web.newSession.prompt", "half a message")
  restoreDrafts()
  expect(getDraft("form/new-session")).toBe("half a message")
  setDraft("form/new-session", "")
  restoreDrafts()
  expect(getDraft("form/new-session")).toBe("")
})
