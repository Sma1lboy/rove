import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { type Spot, duplicateBlock, moveBlock, removeBlock, stepped } from "../../src/editor/rich/move.ts"
import { fakeNavigator, open } from "./rich-stand.ts"

let restore = () => {}
beforeAll(() => {
  restore = fakeNavigator()
})
afterAll(() => restore())

type Opened = Awaited<ReturnType<typeof open>>

function at({ real }: Opened, words: string, unit: "block" | "item"): number {
  let found = -1
  real.state.doc.descendants((node, pos) => {
    if (found >= 0 || !node.isTextblock || !node.textContent.includes(words)) return
    const $in = real.state.doc.resolve(pos + 1)
    let depth = 1
    if (unit === "item") for (depth = $in.depth; $in.node(depth).type.name !== "listItem"; ) depth--
    found = $in.before(depth)
  })
  if (found < 0) throw new Error(`no ${words}`)
  return found
}
const behind = (it: Opened, pos: number): Spot => ({ pos: pos + (it.real.state.doc.nodeAt(pos)?.nodeSize ?? 0) })

function move(it: Opened, from: number, spot: Spot): boolean {
  const tr = moveBlock(it.real.state, from, spot)
  if (tr) it.real.view.dispatch(tr)
  return tr !== null
}

const ODD = `---
owner: web
---

Plan
====

First   words, with *odd*  spacing.\\
and a __loud__ line

*   one
*   two
    *  nested
*   three

| a | b |
|:-:|---|
|1|  2 |

~~~js
const x = 1
~~~

![pic](a.png)

<!-- kept -->

Last words.
`
const blocks = ODD.trimEnd().split("\n\n")
const without = (name: string) => blocks.filter((one) => !one.includes(name))
const placed = (name: string, before: string | null): string => {
  const rest = without(name)
  const to = before === null ? rest.length : rest.findIndex((one) => one.includes(before))
  rest.splice(to, 0, blocks.find((one) => one.includes(name)) as string)
  return `${rest.join("\n\n")}\n`
}

describe("moving a whole block changes its place and not one byte of any block", () => {
  const cases: [name: string, words: string, before: string | null][] = [
    ["paragraph", "First", "Last words"],
    ["heading", "Plan", "Last words"],
    ["list", "nested", "Plan"],
    ["table", "|:-:|", "Plan"],
    ["code", "const x", "First"],
    ["picture", "pic", "First"],
    ["paragraph to the end", "First", null],
  ]
  for (const [name, words, before] of cases)
    test(name, async () => {
      const it = await open(ODD)
      const { doc } = it.real.state
      const top = (part: string) => {
        const nth = blocks.findIndex((one) => one.includes(part))
        let pos = 0
        for (let i = 0; i < nth; i++) pos += doc.child(i).nodeSize
        return pos
      }
      expect(move(it, top(words), { pos: before === null ? doc.content.size : top(before) })).toBe(true)
      expect(await it.saved()).toBe(placed(words, before))
      it.real.commands.undo()
      expect(await it.saved()).toBe(ODD)
    })
})

describe("moving one list item", () => {
  const LIST = "Intro\n\n*   one\n*   two\n    *  nested\n*   three\n\nOutro\n"
  test("inside its list keeps its marker, its spacing and what is under it", async () => {
    const it = await open(LIST)
    expect(move(it, at(it, "two", "item"), { pos: at(it, "one", "item") })).toBe(true)
    expect(await it.saved()).toBe("Intro\n\n*   two\n    *  nested\n*   one\n*   three\n\nOutro\n")
    it.real.commands.undo()
    expect(await it.saved()).toBe(LIST)
  })
  test("under another item", async () => {
    const it = await open(LIST)
    expect(move(it, at(it, "three", "item"), { pos: at(it, "one", "item"), nest: true })).toBe(true)
    const text = await it.saved()
    expect(text).toMatch(/^Intro\n\n\* {3}one\n {4}[*-] +three\n\* {3}two\n {4}\* {2}nested\n\nOutro\n$/)
  })
  test("out of the list becomes a list of its own", async () => {
    const it = await open(LIST)
    expect(move(it, at(it, "one", "item"), behind(it, at(it, "Outro", "block")))).toBe(true)
    expect(await it.saved()).toMatch(/^Intro\n\n\* {3}two\n {4}\* {2}nested\n\* {3}three\n\nOutro\n\n[*-] +one\n$/)
  })
  test("the only item of a nested list takes the empty list with it", async () => {
    const it = await open(LIST)
    expect(move(it, at(it, "nested", "item"), behind(it, at(it, "three", "item")))).toBe(true)
    expect(await it.saved()).toMatch(/^Intro\n\n\* {3}one\n\* {3}two\n\* {3}three\n\* +nested\n\nOutro\n$/)
  })
  test("a numbered list stays in order", async () => {
    const it = await open("1. a\n2. b\n3. c\n")
    expect(move(it, at(it, "c", "item"), { pos: at(it, "a", "item") })).toBe(true)
    expect(await it.saved()).toBe("1. c\n2. a\n3. b\n")
  })
  test("a ticked task stays ticked", async () => {
    const it = await open("- [x] done\n- [ ] open\n")
    expect(move(it, at(it, "done", "item"), behind(it, at(it, "open", "item")))).toBe(true)
    expect(await it.saved()).toBe("- [ ] open\n- [x] done\n")
  })
  test("not into itself, and not to where it is", async () => {
    const it = await open(LIST)
    const two = at(it, "two", "item")
    expect(move(it, two, { pos: at(it, "nested", "item") })).toBe(false)
    expect(move(it, two, { pos: two })).toBe(false)
    expect(move(it, two, { pos: two, nest: true })).toBe(false)
    expect(move(it, two, behind(it, two))).toBe(false)
  })
  test("a paragraph does not land between two items", async () => {
    const it = await open(LIST)
    expect(move(it, at(it, "Intro", "block"), { pos: at(it, "two", "item") })).toBe(false)
  })
})

describe("someone else changes the file before the move is saved", () => {
  const DOC = "one\n\ntwo\n\nthree\n\nfour\n"
  test("a change elsewhere and the move are both kept", async () => {
    const it = await open(DOC)
    move(it, at(it, "one", "block"), behind(it, at(it, "three", "block")))
    await it.outside(DOC.replace("four", "four, by the agent"))
    it.sync.arrive()
    expect(await it.saved()).toBe("two\n\nthree\n\none\n\nfour, by the agent\n")
  })
  test("a change to the block that moved is not lost", async () => {
    const it = await open(DOC)
    move(it, at(it, "one", "block"), behind(it, at(it, "three", "block")))
    await it.outside(DOC.replace("one", "one, by the agent"))
    it.sync.arrive()
    const text = await it.saved()
    expect(text).toContain("one, by the agent")
    for (const word of ["two", "three", "four"]) expect(text.split(word)).toHaveLength(2)
  })
  test("a list item stays an item of its list, wherever the other change is", async () => {
    const list = "Intro\n\n* one\n* two\n* three\n\nOutro\n"
    for (const [was, now] of [
      ["Intro", "Intro, by the agent"],
      ["Outro", "Outro, by the agent"],
      ["* three", "* three, by the agent"],
    ] as const) {
      const it = await open(list)
      move(it, at(it, "two", "item"), { pos: at(it, "one", "item") })
      await it.outside(list.replace(was, now))
      it.sync.arrive()
      expect(await it.saved()).toBe("Intro\n\n* two\n* one\n* three\n\nOutro\n".replace(was, now))
    }
  })
  test("undo after that takes back the move and keeps the other change", async () => {
    const it = await open(DOC)
    move(it, at(it, "one", "block"), behind(it, at(it, "three", "block")))
    await it.outside(DOC.replace("four", "four, by the agent"))
    it.sync.arrive()
    it.real.commands.undo()
    expect(await it.saved()).toBe(DOC.replace("four", "four, by the agent"))
  })
})

describe("the other block actions", () => {
  const DOC = "one\n\n- a\n- b\n\ntwo\n"
  const act = async (words: string, unit: "block" | "item", run: typeof removeBlock) => {
    const it = await open(DOC)
    const tr = run(it.real.state, at(it, words, unit))
    if (tr) it.real.view.dispatch(tr)
    const text = await it.saved()
    it.real.commands.undo()
    expect(await it.saved()).toBe(DOC)
    return text
  }
  test("delete", async () => {
    expect(await act("one", "block", removeBlock)).toBe("- a\n- b\n\ntwo\n")
    expect(await act("a", "item", removeBlock)).toBe("one\n\n- b\n\ntwo\n")
  })
  test("duplicate", async () => {
    expect(await act("two", "block", duplicateBlock)).toBe("one\n\n- a\n- b\n\ntwo\n\ntwo\n")
    expect(await act("a", "item", duplicateBlock)).toBe("one\n\n- a\n- a\n- b\n\ntwo\n")
  })
  test("up and down, and nowhere past the ends", async () => {
    const it = await open(DOC)
    const spot = stepped(it.real.state.doc, at(it, "b", "item"), -1)
    expect(spot && move(it, at(it, "b", "item"), spot)).toBe(true)
    const down = stepped(it.real.state.doc, 0, 1)
    expect(down && move(it, 0, down)).toBe(true)
    expect(await it.saved()).toBe("- b\n- a\n\none\n\ntwo\n")
    expect(stepped(it.real.state.doc, 0, -1)).toBeNull()
  })
})
