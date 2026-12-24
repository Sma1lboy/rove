import { expect, test } from "bun:test"
import { TextDoc, TextRefused, type TextSource } from "../src/editor/text-doc.ts"
import { textDrafts } from "../src/editor/text-drafts.ts"
import { storage } from "./fixtures/draft-storage.ts"

test("a text that can never be saved is not sent again until it is edited", async () => {
  const sent: string[] = []
  const source: TextSource = {
    key: "refused",
    name: "a.txt",
    read: async (known) => (known === "1" ? "unchanged" : { text: "a", rev: "1" }),
    write: async (text) => {
      sent.push(text)
      if (text.includes("城")) throw new TextRefused("no 城")
      return { rev: "2" }
    },
  }
  const doc = new TextDoc(source, textDrafts(storage(), "one"))
  const close = doc.open()
  await Bun.sleep(1)
  doc.edit("a城")
  await doc.save()
  expect(doc.state.get()).toMatchObject({ text: "a城", error: "no 城", refused: true })
  expect((doc as unknown as { timer?: unknown }).timer).toBeUndefined()
  doc.edit("ab")
  await doc.save()
  expect(doc.state.get()).toMatchObject({ text: "ab", error: undefined, disk: { text: "ab", rev: "2" } })
  expect(sent).toEqual(["a城", "ab"])
  close()
})
