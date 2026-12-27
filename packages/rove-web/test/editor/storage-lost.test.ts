import { expect, test } from "bun:test"
import type { Drafts } from "../../src/editor/text-drafts.ts"
import { browser } from "../fixtures/draft-shelf.ts"
import { draft } from "../fixtures/draft-storage.ts"
import { turn } from "../fixtures/text-doc.ts"

const long = (word: string) => word.padEnd(500, "x")

async function keep(page: Drafts, text: string, key = "k") {
  page.set(key, draft(text))
  page.flush()
  await turn()
}

test("when the browser loses what it stored, open texts are said not to be stored until they are stored again", async () => {
  const { page, lose, texts, is } = browser()
  const one = page()
  await keep(one, long("one"))
  await keep(one, long("two"), "other")
  await keep(one, "short", "small")
  is.full = true
  lose()
  expect(one.unstored.get()).toEqual(new Set(["k", "other"]))
  await turn()
  expect(texts()).toEqual([])
  is.full = false
  one.flush()
  await turn()
  expect(one.unstored.get().size > 0).toBe(false)
  expect(texts().sort()).toEqual([long("one"), long("two")])
  const next = page()
  await next.load("k")
  expect(next.take("k")?.text).toBe(long("one"))
})
