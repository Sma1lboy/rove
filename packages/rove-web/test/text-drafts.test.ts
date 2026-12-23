import { expect, test } from "bun:test"
import { textDrafts } from "../src/editor/text-drafts.ts"
import { storage } from "./fixtures/draft-storage.ts"

const draft = (text: string) => ({ text, base: null, held: false })

test("a draft the browser has no room for is known", () => {
  const drafts = textDrafts(storage(10), "one")
  drafts.set("k", { text: "far too long", base: null, held: false })
  drafts.flush()
  expect(drafts.unstored()).toBe(true)
  drafts.delete("k")
  expect(drafts.unstored()).toBe(false)
})

test("after two crashes the newest text is offered, and saving it leaves no older one to come back", async () => {
  const disks = storage()
  const x = textDrafts(disks, "x")
  x.set("k", draft("old"))
  x.flush()
  await Bun.sleep(2)
  const y = textDrafts(disks, "y")
  expect(y.take("k")?.text).toBe("old")
  y.set("k", draft("newer"))
  y.flush()
  const z = textDrafts(disks, "z")
  expect(z.take("k")?.text).toBe("newer")
  const reloaded = textDrafts(disks, "y")
  reloaded.take("k")
  reloaded.delete("k")
  expect(textDrafts(disks, "w").take("k")).toBeUndefined()
})

test("a window that is still open does not lose its text when another one takes it over and saves", async () => {
  const disks = storage()
  const a = textDrafts(disks, "a")
  a.set("k", draft("typed in a"))
  a.flush()
  const b = textDrafts(disks, "b")
  b.take("k")
  b.delete("k")
  a.flush()
  expect(textDrafts(disks, "a").take("k")?.text).toBe("typed in a")
  await Bun.sleep(2)
  const c = textDrafts(disks, "c")
  c.take("k")
  a.set("k", draft("typed on in a"))
  a.flush()
  c.delete("k")
  expect(textDrafts(disks, "a").take("k")?.text).toBe("typed on in a")
})

test("a browser that keeps nothing is known", () => {
  const drafts = textDrafts(null, "one")
  drafts.set("k", draft("mine"))
  drafts.flush()
  expect(drafts.unstored()).toBe(true)
})

test("text a tab of the last release typed after it was taken over stays", () => {
  const disks = storage()
  const old = (text: string) => disks.setItem("rove.web.textDraft old k", JSON.stringify(draft(text)))
  old("typed")
  const next = textDrafts(disks, "next")
  expect(next.take("k")?.text).toBe("typed")
  old("typed on")
  next.delete("k")
  expect(textDrafts(disks, "w").take("k")?.text).toBe("typed on")
})

test("after a crash the text is known before the file is opened, and follows a rename", () => {
  const disks = storage()
  const crashed = textDrafts(disks, "crashed")
  crashed.set("k", draft("mine"))
  crashed.flush()
  const next = textDrafts(disks, "next")
  expect(next.has("k")).toBe(true)
  next.move("k", "renamed")
  expect(next.has("k")).toBe(false)
  expect(next.take("renamed")?.text).toBe("mine")
})
