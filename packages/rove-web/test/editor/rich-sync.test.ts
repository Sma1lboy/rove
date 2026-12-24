import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { Fragment, Slice } from "@tiptap/pm/model"
import { TextSelection } from "@tiptap/pm/state"
import { safeHref } from "../../src/editor/rich/links.ts"
import { markdownSlice } from "../../src/editor/rich/plugins/clipboard.ts"
import { TextDoc, type TextSource } from "../../src/editor/text-doc.ts"
import { textDrafts } from "../../src/editor/text-drafts.ts"
import { storage } from "../fixtures/draft-storage.ts"
import { fakeNavigator, mount } from "./rich-stand.ts"

let restore = () => {}
beforeAll(() => {
  restore = fakeNavigator()
})
afterAll(() => restore())

async function open(text: string, beginningFirst = false) {
  const disk: { text: string; rev: number; gone?: boolean; readOnly?: "too-large" } = { text, rev: 1 }
  const now = () => ({ text: disk.text, rev: String(disk.rev), ...(disk.readOnly && { readOnly: disk.readOnly }) })
  const source: TextSource = {
    key: "test:doc.md",
    name: "doc.md",
    read: async (known) => (disk.gone ? null : known === String(disk.rev) ? "unchanged" : now()),
    write: async (next, base) => {
      if (base !== (disk.gone ? null : String(disk.rev))) return { conflict: disk.gone ? null : now() }
      disk.text = next
      disk.rev++
      return { rev: String(disk.rev) }
    },
  }
  const doc = new TextDoc(source, textDrafts(storage(), "one"))
  doc.open()
  await doc.refresh()
  await Bun.sleep(0)
  const { real, typing, sync } = mount(doc, beginningFirst)
  return {
    doc,
    sync,
    typing,
    real,
    disk,
    type(after: string, text: string) {
      let at = -1
      real.state.doc.descendants((node, pos) => {
        if (at < 0 && node.isText && node.text?.includes(after)) at = pos + node.text.indexOf(after) + after.length
      })
      for (const letter of text) real.view.dispatch(real.state.tr.insertText(letter, at++))
    },
    async outside(text: string) {
      disk.text = text
      disk.rev++
      await doc.refresh()
    },
    async saved() {
      sync.send()
      await doc.save()
      return disk.text
    },
  }
}

describe("typing that was not saved yet survives what an agent does to its block", () => {
  const doc = "one\n\ntwo words\n\nthree\n"
  const cases: [name: string, before: string, after: string][] = [
    ["paragraph deleted", doc, "one\n\nthree\n"],
    ["paragraph rewritten", doc, "one\n\nentirely different\n\nthree\n"],
    ["paragraph made a heading", doc, "one\n\n## two words\n\nthree\n"],
    ["paragraph made a list", doc, "one\n\n- two words\n\nthree\n"],
    ["list item deleted", "- a\n- two words\n- c\n", "- a\n- c\n"],
    ["code block deleted", "one\n\n```\ntwo words\n```\n", "one\n"],
    ["table row deleted", "| a | b |\n| - | - |\n| two | x |\n| e | f |\n", "| a | b |\n| - | - |\n| e | f |\n"],
    ["whole file rewritten", doc, "# New\n\nfresh start\n"],
  ]
  for (const [name, before, after] of cases)
    test(name, async () => {
      const it = await open(before)
      it.type("two", " TYPED")
      await it.outside(after)
      it.sync.arrive()
      const text = await it.saved()
      expect(text.split("TYPED")).toHaveLength(2)
      for (const line of after.split("\n").filter((line) => !line.includes("two"))) expect(text).toContain(line)
    })

  test("text half way through an input method is kept when the editor closes", async () => {
    const it = await open("one\n\ntwo\n")
    it.typing.composing = true
    it.type("two", "你好")
    await it.outside("AGENT\n\ntwo\n")
    it.sync.arrive()
    it.sync.stop()
    expect(await it.saved()).toBe("AGENT\n\ntwo你好\n")
  })

  test("a save due before the agent's text was taken in does not undo the agent", async () => {
    const it = await open("one\n\ntwo\n")
    it.type("two", "X")
    await it.outside("AGENT\n\ntwo\n")
    it.sync.send()
    expect(await it.saved()).toBe("AGENT\n\ntwoX\n")
  })

  test("one hand-in is enough when an outside change is waiting", async () => {
    const it = await open("one\n\ntwo\n")
    it.type("two", "X")
    await it.outside("AGENT\n\ntwo\n")
    it.sync.send(true)
    expect(it.doc.state.get().text).toBe("AGENT\n\ntwoX\n")
  })

  test("it goes along when the agent moves its block", async () => {
    const it = await open("one\n\ntwo\n\nthree\n")
    it.type("two", " TYPED")
    await it.outside("two\n\none\n\nthree\n")
    expect(await it.saved()).toBe("two TYPED\n\none\n\nthree\n")
  })

  for (const how of ["closes", "stays open"])
    test(`it is held when the file is deleted and the editor ${how}`, async () => {
      const it = await open("one\n\ntwo\n")
      it.type("one", " TYPED")
      it.disk.gone = true
      await it.doc.refresh()
      if (how === "closes") it.sync.stop()
      else it.sync.arrive()
      expect(it.doc.state.get()).toMatchObject({ text: "one TYPED\n\ntwo\n", conflict: { disk: null } })
      await it.doc.overwrite()
      expect(it.disk.text).toBe("one TYPED\n\ntwo\n")
    })

  test("it is held when the file cannot be read any more", async () => {
    const it = await open("one\n")
    it.type("one", " TYPED")
    it.disk.readOnly = "too-large"
    await it.outside("")
    it.sync.stop()
    expect(it.doc.state.get()).toMatchObject({ text: "one TYPED\n", conflict: { disk: { readOnly: "too-large" } } })
  })

  test("every undo still works after the agent changed the file", async () => {
    const it = await open("one\n\ntwo\n\nthree\n")
    it.type("three", " THREE")
    it.type("two", " TYPED")
    await it.outside("AGENT\n\none\n\ntwo\n\nthree\n")
    it.sync.arrive()
    it.real.commands.undo()
    expect(await it.saved()).toBe("AGENT\n\none\n\ntwo\n\nthree THREE\n")
    it.real.commands.undo()
    expect(await it.saved()).toBe("AGENT\n\none\n\ntwo\n\nthree\n")
    it.real.commands.redo()
    expect(await it.saved()).toBe("AGENT\n\none\n\ntwo\n\nthree THREE\n")
  })

  test("deleting a word the agent deleted too does not take the end of the one before it", async () => {
    const it = await open("onward forward end\n")
    it.real.view.dispatch(it.real.state.tr.delete(7, 15))
    await it.outside("inward end\n")
    expect(await it.saved()).toBe("inward end\n")
  })

  test("deleting up to a word the agent put one in front of leaves the new word whole", async () => {
    const it = await open("see. unit test\n")
    it.real.view.dispatch(it.real.state.tr.delete(1, 7))
    await it.outside("see. under unit test\n")
    it.sync.arrive()
    expect(await it.saved()).toBe("see. under unit test\n")
  })

  test("typing stays where it was typed when its line also starts with a space nobody saved", async () => {
    const it = await open("one two three\n")
    it.real.view.dispatch(it.real.state.tr.insertText(" ", 1))
    await it.saved()
    it.type("one", " mine")
    await it.outside("one two theirs three\n")
    it.sync.arrive()
    expect(await it.saved()).toBe("one mine two theirs three\n")
  })

  for (const typed of [" mine", " "])
    test(`a paste from the end of a moved block goes beside it, after typing ${JSON.stringify(typed)}`, async () => {
      const it = await open("one\n\ntwo words\n\nthree\n")
      it.type("two words", typed)
      const { doc, tr } = it.real.state
      const end = doc.child(0).nodeSize + doc.child(1).nodeSize - 1
      const paragraph = (text: string) => it.real.schema.node("paragraph", null, text ? it.real.schema.text(text) : [])
      it.real.view.dispatch(
        tr.replace(end, end + 2, new Slice(Fragment.from([paragraph(""), paragraph("more ")]), 1, 1)),
      )
      await it.outside("two words\n\none\n\nthree\n")
      it.sync.arrive()
      const text = await it.saved()
      expect(text).toContain(`two words${typed}`.trim())
      expect(text).toContain("more")
    })

  test("a file that can no longer be shown formatted asks instead of overwriting", async () => {
    const it = await open("one\n\ntwo\n")
    it.type("two", "X")
    await it.outside("AGENT\r\nx\n\ntwo\n")
    it.sync.stop()
    await it.doc.save()
    expect(it.disk.text).toBe("AGENT\r\nx\n\ntwo\n")
    expect(it.doc.state.get()).toMatchObject({ text: "one\n\ntwoX\n", conflict: { disk: { text: it.disk.text } } })
  })
})

describe("nothing is written that nobody typed", () => {
  test("a list after a code block without an end does not join its last line", async () => {
    const it = await open("1. ```ts\n   code\n\n- item\n  - inner\n")
    it.type("code", "!")
    expect(await it.saved()).toMatch(/\n- item\n {2}- inner\n$/)
  })
  for (const text of ["\n", "  \n\n", "\r\n", "a\n\n&#32;\n\nb\n"])
    test(`opening and closing ${JSON.stringify(text)}`, async () => {
      const it = await open(text)
      it.sync.stop()
      expect(await it.saved()).toBe(text)
    })
  test("editing beside a block that looks empty keeps it", async () => {
    const it = await open("a\n\n&#32;\n\nb\n")
    it.type("a", "!")
    expect(await it.saved()).toBe("a!\n\n&#32;\n\nb\n")
  })
  test("a file name from an agent does not become a web link", async () => {
    const it = await open("one\n")
    await it.outside("one\n\nRead CLAUDE.md\n\nthen go\n")
    it.sync.arrive()
    expect(await it.saved()).toBe("one\n\nRead CLAUDE.md\n\nthen go\n")
  })
  test("a file name typed by hand does not either, a web address does", async () => {
    const it = await open("run it\n")
    it.type("it", " build.py and https://rove.run now")
    expect(await it.saved()).toBe("run it build.py and https://rove.run now\n")
    expect(it.real.state.doc.rangeHasMark(20, 36, it.real.schema.marks.link as never)).toBe(true)
  })
})

test("pasted Markdown keeps the words of an unsafe link and drops its address", async () => {
  const it = await open("before\n")
  const slice = markdownSlice(it.real.schema, "[x](javascript:alert(1)) ![pic](javascript:y) [ok](https://a.b)")
  if (!slice) throw new Error("nothing to paste")
  const at = TextSelection.create(it.real.state.doc, 7)
  it.real.view.dispatch(it.real.state.tr.setSelection(at).replaceSelection(slice))
  expect(await it.saved()).toBe("beforex pic [ok](https://a.b)\n")
})

test("only links that open a page or an address in the document are allowed", () => {
  for (const bad of [
    "javascript:x",
    "java\nscript:x",
    "data:text/html,x",
    "file:///etc",
    "//evil.com",
    "/\\evil.com",
    "\\\\evil.com",
  ])
    expect(safeHref(bad)).toBeNull()
  for (const good of ["https://a.b", "notes.md:12", "mailto:a@b.c", "./x.md", "/docs/x.md", "#part"])
    expect(safeHref(good)).toBe(good)
})

describe("a long document that shows its beginning first", () => {
  const rows = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `- row ${from + i}\n`).join("")
  const long = `# Long\n\nsee [a link][far] too\n\n${rows(0, 9000)}\n[far]: https://rove.run\n\nlast words\n`
  const words = ({ real }: Awaited<ReturnType<typeof open>>) => real.state.doc.textContent

  test("nothing can be written into the beginning or saved from it", async () => {
    const at = await open(long, true)
    expect(at.sync.whole).toBe(false)
    expect(words(at)).toContain("row 9")
    expect(words(at)).not.toContain("last words")
    at.type("row 9", "lost")
    expect(words(at)).not.toContain("lost")
    at.sync.send(true)
    at.doc.keepNow()
    expect(await at.saved()).toBe(long)
    at.sync.stop()
    expect(at.doc.state.get().text).toBe(long)
    expect(at.disk.rev).toBe(1)
  })

  test("the rest follows, and editing then saves all of it", async () => {
    const at = await open(long, true)
    at.sync.finish()
    expect(words(at)).toContain("last words")
    const plain = await open(long)
    expect(at.real.state.doc.toJSON()).toEqual(plain.real.state.doc.toJSON())
    expect(at.real.state.doc.child(1).child(1).type.name).toBe("chip")
    at.type("row 9", "!")
    expect(await at.saved()).toBe(long.replace("row 9\n", "row 9!\n"))
  })

  test("a change from outside in between is in the finished document", async () => {
    const at = await open(long, true)
    const next = long.replace("row 9\n", "row nine\n").replace("last words", "an agent's words")
    await at.outside(next)
    at.sync.arrive()
    expect(at.sync.whole).toBe(false)
    at.sync.finish()
    expect(words(at)).toContain("row nine")
    expect(words(at)).toContain("an agent's words")
    at.type("row 10", "!")
    expect(await at.saved()).toBe(next.replace("row 10\n", "row 10!\n"))
  })

  test("a short document, or one long line, opens whole", async () => {
    expect((await open("# Short\n\nwords\n", true)).sync.whole).toBe(true)
    expect((await open("word ".repeat(20_000), true)).sync.whole).toBe(true)
  })
})
