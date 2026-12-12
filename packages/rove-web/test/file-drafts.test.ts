import { expect, test } from "bun:test"
import { fileDraft } from "../src/file-drafts.ts"
import type { AppModel } from "../src/model.ts"

test("an intentionally empty draft and its conflict stay scoped to a single connection, bot and file", () => {
  const model = {} as AppModel
  const memory = () => fileDraft(model, "Alfred", "MEMORY.md")
  const edit = { draft: "", base: "old", conflict: "new" }
  memory().keep(edit)
  expect(memory().read()).toEqual(edit)
  expect(fileDraft(model, "Yuzu", "MEMORY.md").read()).toBeNull()
  expect(fileDraft(model, "Alfred", "SOUL.md").read()).toBeNull()
  expect(fileDraft({} as AppModel, "Alfred", "MEMORY.md").read()).toBeNull()
  memory().discard()
  expect(memory().read()).toBeNull()
})

test("unchanged files stay closed and a save completing after a remount clears the draft", () => {
  const model = {} as AppModel
  const open = () => fileDraft(model, "Alfred", "SOUL.md")
  const first = open()
  first.keep({ draft: "original", base: "original", conflict: null })
  expect(open().read()).toBeNull()
  first.keep({ draft: "new", base: "original", conflict: null })
  const received: string[] = []
  const close = first.onSaved(() => received.push("unmounted"))
  close()
  const reopened = open()
  reopened.onSaved((text) => received.push(text))
  first.saved("new")
  expect(received).toEqual(["new"])
  expect(reopened.read()).toBeNull()
})
