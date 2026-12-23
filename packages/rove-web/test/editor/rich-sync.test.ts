import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import { safeHref } from "../../src/editor/rich/links.ts"
import { markdownSlice } from "../../src/editor/rich/plugins/clipboard.ts"
import { schemaExtensions } from "../../src/editor/rich/schema.ts"
import { RichSync } from "../../src/editor/rich/sync.ts"
import { TextDoc, type TextSource } from "../../src/editor/text-doc.ts"
import type { Draft, Drafts } from "../../src/editor/text-drafts.ts"
import { createStore } from "../../src/store.ts"

const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, "navigator")
beforeAll(() => {
  const value = { platform: "MacIntel", userAgent: "test", language: "en" }
  Object.defineProperty(globalThis, "navigator", { configurable: true, value })
})
afterAll(() => {
  if (navigatorBefore) Object.defineProperty(globalThis, "navigator", navigatorBefore)
})

function memoryDrafts(): Drafts {
  const held = new Map<string, Draft>()
  return {
    has: (key) => held.has(key),
    take: (key) => held.get(key),
    set: (key, draft) => void held.set(key, draft),
    delete: (key) => void held.delete(key),
    move: () => {},
    leave: () => {},
    flush: () => {},
    unstored: createStore(new Set()),
  }
}

async function open(text: string) {
  const disk = { text, rev: 1 }
  const now = () => ({ text: disk.text, rev: String(disk.rev) })
  const source: TextSource = {
    key: "test:doc.md",
    name: "doc.md",
    read: async (known) => (known === String(disk.rev) ? "unchanged" : now()),
    write: async (next, base) => {
      if (base !== String(disk.rev)) return { conflict: now() }
      disk.text = next
      disk.rev++
      return { rev: String(disk.rev) }
    },
  }
  const doc = new TextDoc(source, memoryDrafts())
  doc.open()
  await doc.refresh()
  await Bun.sleep(0)
  const real = new Editor({
    element: null,
    injectCSS: false,
    content: { type: "doc", content: [{ type: "paragraph" }] },
    extensions: schemaExtensions(),
  })
  real.view.updateState(real.state.reconfigure({ plugins: real.extensionManager.plugins }))
  const typing = { composing: false }
  const view = {
    updateState: (state: typeof real.state) => real.view.updateState(state),
    dispatch: (tr: typeof real.state.tr) => real.view.dispatch(tr),
    dom: { children: [], addEventListener: () => {} },
    get composing() {
      return typing.composing
    },
  }
  const editor = {
    schema: real.schema,
    view,
    isDestroyed: false,
    on: real.on.bind(real),
    get state() {
      return real.state
    },
  }
  const sync = new RichSync(editor as unknown as Editor, doc, () => null)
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
  for (const good of ["https://a.b", "mailto:a@b.c", "./x.md", "/docs/x.md", "#part"]) expect(safeHref(good)).toBe(good)
})
