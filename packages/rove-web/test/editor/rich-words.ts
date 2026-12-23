import type { Editor } from "@tiptap/core"
import type { Node as PmNode } from "@tiptap/pm/model"
import { TextSelection } from "@tiptap/pm/state"
import { BridgeRequestError } from "../../src/bridge.ts"
import { deleteAcross } from "../../src/editor/rich/blocks.ts"
import { MarkdownDocument, childrenOf } from "../../src/editor/rich/markdown/document.ts"
import { sizeOf } from "../../src/editor/rich/patch.ts"
import { TextDoc, type TextSource } from "../../src/editor/text-doc.ts"
import { storage } from "../fixtures/draft-storage.ts"
import { fakeNavigator, mount } from "./rich-stand.ts"
import {
  ACTS,
  MARKS,
  blocksOf,
  brokenUp,
  changeBlock,
  decoded,
  fakeClock,
  halfLeft,
  mineIn,
  pageOf,
  randomFrom,
  textOf,
  tokenMaker,
  tokens,
  trouble,
} from "./rich-words-kit.ts"

export async function runWords(seed: number, rounds: number): Promise<{ did: Record<string, number> }> {
  const random = randomFrom(seed)
  const { below, chance, pick, byWeight } = random
  const putBack = fakeNavigator()
  const clock = fakeClock()
  const did: Record<string, number> = {}
  const trail: string[] = []
  const typed = new Set<string>()
  const token = tokenMaker(typed)
  const typedIn = (text: string) => mineIn(text).filter((one) => typed.has(one))
  const note = (name: string, more = "") => {
    did[name] = (did[name] ?? 0) + 1
    trail.push(`${name} ${more}`)
    if (trail.length > 60) trail.shift()
  }

  const word = () => token("a")
  const fresh = blocksOf(word)

  const disk = { text: "", rev: 1, locked: false, unreadable: false, gone: false }
  const blocks = () => disk.text.replace(/\n+$/, "").split("\n\n")
  const now = () => {
    if (disk.gone) return null
    const rev = `${disk.rev}${disk.unreadable ? "x" : ""}`
    return disk.unreadable ? { text: "", rev, readOnly: "too-large" as const } : { text: disk.text, rev }
  }
  const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
  let [mine, touched, twoVersions] = [new Set<string>(), new Set<string>(), new Set<string>()]
  const agentRemoved = new Set<string>()
  const halves = new Set<string>()
  let [moved, changed, ours] = [new Set<string>(), new Set<string>(), new Set<string>()]
  let [replacing, flaky, open] = [false, true, false]
  let broken: unknown

  const fail = (what: string): never => {
    broken ??= new Error(
      `seed ${seed}, round ${round}: ${what}\n\nlast steps:\n${trail.join("\n")}\n\nfile:\n${disk.text}\n\neditor:\n${textOf(it.real.state.doc)}`,
    )
    throw broken
  }
  const marked = (line: string) => (tokens(line).some((one) => ours.has(one)) ? tokens(line).join(" ") : line)
  const untouchedLines = (text: string) =>
    text
      .split("\n")
      .filter(
        (line) => tokens(line).length > 0 && tokens(line).every((one) => !touched.has(one) && !twoVersions.has(one)),
      )
      .map(marked)

  const source: TextSource = {
    key: `test:words-${seed}.md`,
    name: "words.md",
    async read(known) {
      const got = known !== undefined && known === now()?.rev ? "unchanged" : now()
      await wait(below(40))
      return got
    },
    async write(next, base, force) {
      await wait(below(60))
      if (flaky && chance(0.03)) throw new Error("the request did not arrive")
      if (disk.unreadable || base !== (disk.gone ? null : String(disk.rev))) return { conflict: now() }
      if (disk.locked && !force) throw new BridgeRequestError("FILE_READ_ONLY", "read-only")
      if (flaky && chance(0.05)) {
        await agent()
        note("at the same moment")
        return chance(0.5) ? { conflict: now(), kept: "words.rove-1.md" } : { conflict: now() }
      }
      if (!replacing) {
        const want = untouchedLines(disk.text)
        const keep = new Set(want)
        const got = next
          .split("\n")
          .map(marked)
          .filter((line) => keep.has(line))
        if (got.join("\n") !== want.join("\n"))
          fail(`a save changed lines nobody touched\nwanted\n${want.join("\n")}\ngot\n${got.join("\n")}\nin\n${next}`)
      }
      replacing = false
      disk.text = next
      disk.gone = false
      disk.rev++
      const done = { rev: String(disk.rev) }
      if (flaky && chance(0.03)) throw new Error("the answer was lost")
      await wait(below(60))
      return done
    },
  }
  const [tab, disks] = [storage(), storage()]
  let [living, told, round] = [pageOf(tab, disks), false, 0]
  const newDoc = () => {
    told = false
    return new TextDoc(living.reach(source), living.drafts, () => {
      told = true
    })
  }
  let doc = newDoc()
  let close = () => {}
  let it = null as unknown as ReturnType<typeof mount>
  let stopWatching = () => {}

  const shut = () => {
    const { phase, disk: seen, conflict } = doc.state.get()
    return phase !== "ready" || (seen?.readOnly !== undefined && !conflict)
  }
  const watchReturn = () => {
    stopWatching = doc.state.subscribe(() => {
      if (shut()) return
      stopWatching()
      show()
    })
  }
  const show = () => {
    it = mount(doc)
    open = true
    if (doc.state.get().text === disk.text) ours = new Set()
    const { sync } = it
    const arrive = sync.arrive.bind(sync)
    sync.arrive = (force) => {
      const fine = arrive(force)
      landed(force)
      return fine
    }
    let { outside } = doc.state.get()
    stopWatching = doc.state.subscribe(() => {
      const next = doc.state.get().outside
      if (next === outside) return
      outside = next
      if (shut()) {
        note("editor closed")
        hide()
        return watchReturn()
      }
      const { sync } = it
      setTimeout(() => {
        if (open && it.sync === sync) sync.arrive()
      }, below(20))
    })
  }
  const landed = (force?: boolean) => {
    if (it.typing.composing && !force) return
    const opened = new MarkdownDocument(it.real.schema).open(doc.state.get().text)
    const shown = childrenOf(it.real.state.doc)
    const file = "nodes" in opened ? opened.nodes : []
    const all = (nodes: readonly PmNode[]) => new Set(nodes.map((node) => JSON.stringify(node)))
    const [inFile, inEditor] = [all(file), all(shown)]
    for (const block of shown) if (!inFile.has(JSON.stringify(block))) touch(textOf(block))
    for (const block of file) if (!inEditor.has(JSON.stringify(block))) touch(textOf(block))
  }
  const hide = () => {
    stopWatching()
    if (!open) return
    open = false
    it.sync.stop()
    it.real.destroy()
  }
  const openAgain = async () => {
    doc = newDoc()
    close = doc.open()
    for (let i = 0; i < 30 && doc.state.get().phase === "loading"; i++) await clock.pass(100)
    const { phase } = doc.state.get()
    if (phase !== "ready" && phase !== "gone") fail(`the document did not open: ${phase}`)
    if (shut()) watchReturn()
    else show()
  }

  const touch = (text: string) => {
    for (const one of tokens(text)) {
      touched.add(one)
      ours.add(one)
    }
  }
  const user = (name: string, act: () => unknown) => {
    const before = it.real.state.doc
    act()
    const after = it.real.state.doc
    if (before.eq(after)) return
    if (name === "type") did.type = (did.type ?? 0) + 1
    else note(name)
    const [old, next] = [childrenOf(before), childrenOf(after)]
    const [was, kept] = [new Set(old), new Set(next)]
    const stayed = next.filter((block) => was.has(block))
    const inOrder = old.filter((block) => kept.has(block)).every((block, i) => block === stayed[i])
    for (const block of old) if (!kept.has(block) || !inOrder) touch(textOf(block))
    for (const block of next)
      if (!was.has(block) || next.indexOf(block) !== next.lastIndexOf(block)) touch(textOf(block))
    if (/^(?!type|compose)/.test(name))
      for (const block of [...old.filter((one) => !kept.has(one) || !inOrder), ...next.filter((one) => !was.has(one))])
        for (const one of tokens(textOf(block))) twoVersions.add(one)
    const times = (one: string, words: readonly string[]) => words.filter((other) => other === one).length
    const [were, are] = [typedIn(textOf(before)), typedIn(textOf(after))]
    const left = new Set(are.filter((one) => times(one, are) >= times(one, were)))
    const [had, has] = [textOf(before), textOf(after)].map(decoded) as [string, string]
    for (const one of mine)
      if (!left.has(one) && (had.includes(one) || (brokenUp(one, had) && !brokenUp(one, has)))) mine.delete(one)
    for (const one of were) if (!are.includes(one) && halfLeft(one, has)) halves.add(one)
    for (const one of left) if (!typedIn(textOf(before)).includes(one) && !agentRemoved.has(one)) mine.add(one)
  }

  const places = () => {
    const out: { pos: number; node: PmNode }[] = []
    it.real.state.doc.descendants((node, pos) => {
      if (node.isTextblock) out.push({ node, pos })
    })
    return out
  }
  const select = (from: number, to = from) => {
    const { state, view } = it.real
    const $from = state.doc.resolve(from)
    const at = from === to ? TextSelection.near($from) : TextSelection.between($from, state.doc.resolve(to))
    view.dispatch(state.tr.setSelection(at))
  }
  const go = () => {
    const { pos, node } = pick(places())
    select(pos + 1 + below(node.content.size + 1))
  }
  const insert = (text: string) => it.real.view.dispatch(it.real.state.tr.insertText(text))
  const type = (text: string) => {
    for (const letter of text) user("type", () => insert(letter))
    trail.push(`  typed ${JSON.stringify(text)}`)
  }
  const command =
    (name: string, ...runs: ((editor: Editor) => unknown)[]) =>
    () =>
      user(name, () => {
        for (const run of runs) run(it.real)
      })
  const move = () => {
    const { state, view } = it.real
    const { doc: all } = state
    if (all.childCount < 3) return
    const i = below(all.childCount)
    const block = all.child(i)
    const from = sizeOf(childrenOf(all).slice(0, i))
    for (const one of tokens(textOf(block))) touched.add(one)
    const { tr } = state
    tr.delete(from, from + block.nodeSize)
    const to = childrenOf(tr.doc).slice(0, below(tr.doc.childCount + 1))
    if (to.length !== i) view.dispatch(tr.insert(sizeOf(to), block))
  }
  const compose = async () => {
    const { real } = it
    it.typing.composing = true
    user("compose", () => insert(" "))
    const text = token("u")
    for (let n = 1; n <= text.length; n += 2) {
      if (!open || it.real !== real) return
      const { state, view } = it.real
      const typed = n === 1 ? 0 : n - 2
      user("compose", () =>
        view.dispatch(state.tr.insertText(text.slice(0, n), state.selection.from - typed, state.selection.from)),
      )
      if (chance(0.4)) await agent()
      await clock.pass(below(400))
      if (chance(0.03)) return reopen()
    }
    if (!open || it.real !== real) return
    user("compose", () => insert(`${text.slice(-1)} `))
    it.typing.composing = false
    it.composed()
  }
  const deletion = () => {
    const { from } = it.real.state.selection
    const { size } = it.real.state.doc.content
    const reach = chance(0.2) ? 60 : 12
    select(Math.max(0, from - below(reach)), Math.min(size, from + below(reach)))
    it.real.commands.deleteSelection()
  }
  const edits: [number, () => unknown][] = [
    [30, () => type(` ${token("u")} `)],
    [6, () => type(pick(MARKS))],
    [10, go],
    [10, compose],
    [10, command("delete", deletion)],
    [8, command("split", deleteAcross, (e) => e.commands.splitBlock())],
    [4, command("split item", (e) => e.commands.splitListItem("listItem"))],
    [4, command("sink", (e) => e.commands.sinkListItem("listItem"))],
    [4, command("lift", (e) => e.commands.liftListItem("listItem"))],
    [4, command("join", (e) => e.commands.joinBackward())],
    [6, command("move", move)],
    [3, command("heading", (e) => e.commands.toggleHeading({ level: pick([1, 2, 3] as const) }))],
    [3, command("bullets", (e) => e.commands.toggleBulletList())],
    [3, command("numbers", (e) => e.commands.toggleOrderedList())],
    [2, command("quote", (e) => e.commands.toggleBlockquote())],
    [2, command("plain", (e) => e.commands.clearNodes())],
    [2, command("bold", (e) => e.commands.toggleBold())],
    [2, command("table", (e) => !e.isActive("table") && e.commands.insertTable({ rows: 2, cols: 2 }))],
    [3, command("row", (e) => e.commands.addRowAfter())],
    [2, command("no row", (e) => e.commands.deleteRow())],
    [2, command("column", (e) => e.commands.addColumnAfter())],
    [12, command("undo", (e) => e.commands.undo())],
    [6, command("redo", (e) => e.commands.redo())],
  ]
  const edit = async () => void (await (open ? byWeight(edits)() : clock.pass(100)))

  const removeWord = (one: string) => {
    for (const words of [mine, halves]) words.delete(one)
    agentRemoved.add(one)
  }
  const removeHalves = (had: string, has: string) => {
    for (const one of [...halves]) if (halfLeft(one, had) && !halfLeft(one, has)) removeWord(one)
  }
  const agent = async () => {
    if (disk.unreadable || disk.gone) return
    const all = blocks()
    const { $from } = it.real.state.selection
    const near = $from.depth ? tokens(textOf($from.node(1))) : []
    const same = all.findIndex((block) => tokens(block).some((one) => near.includes(one)))
    const i = same >= 0 && chance(0.6) ? same : below(all.length)
    const block = all[i] as string
    const act = all.length > 45 ? "delete" : all.length < 12 ? "add" : pick(ACTS)
    changeBlock(all, i, act, random, word)
    const next = `${all.filter((one) => one.trim()).join("\n\n")}\n`
    if (next === disk.text) return
    const [had, has] = [decoded(disk.text), decoded(next)]
    removeHalves(had, has)
    note(`agent: ${act}`, JSON.stringify(block.slice(0, 80)))
    for (const one of tokens(block)) {
      if ((act === "move" ? changed : moved).has(one)) twoVersions.add(one)
      if (act === "move") moved.add(one)
      if (act === "word") changed.add(one)
    }
    const left = new Set(tokens(next))
    for (const one of tokens(disk.text)) if (!left.has(one)) removeWord(one)
    const inEditor = tokens(textOf(it.real.state.doc))
    for (const one of mine) if (!inEditor.includes(one) && brokenUp(one, had) && !brokenUp(one, has)) mine.delete(one)
    disk.text = next
    disk.rev++
    if (chance(0.5) && !doc.state.get().saving) void doc.refresh()
  }

  const stayAway = async () => {
    await clock.pass(3000)
    const { text } = doc.state.get()
    const kept = `${disk.text}\n${told ? text : ""}`
    const left = [...mine].filter((one) => !brokenUp(one, decoded(kept)))
    if (left.length) fail(`closed without a word about ${left.join(" ")}`)
    const { error, conflict } = doc.state.get()
    if (told && text === disk.text && !disk.gone && !error && !conflict?.disk?.readOnly)
      fail("told about text that is saved")
    note(told ? "closed and told" : "closed and saved")
  }
  const reopen = async () => {
    const how = pick(["close", "switch", "killed"])
    note(how)
    if (how === "switch") {
      if (!open) return
      hide()
      show()
      return
    }
    if (how === "close") {
      hide()
      close()
      if (chance(0.5)) await clock.pass(below(300))
      else if (chance(0.5)) await stayAway()
    } else {
      if (open) it.sync.send(true)
      stopWatching()
      open = false
      it.real.destroy()
      doc.keepNow()
      living.die()
      living = pageOf(tab, disks)
      doc.state.set({ ...doc.state.get(), phase: "failed", saving: true })
    }
    await openAgain()
  }

  const answer = async () => {
    if (open) it.sync.send(true)
    const { conflict, locked } = doc.state.get()
    if (!conflict && locked) {
      note("save anyway")
      void doc.saveAnyway()
      return clock.pass(500)
    }
    if (!conflict || conflict.disk?.readOnly) return
    const how = pick(["overwrite", "reload", "keep", "undo reload"])
    note(`conflict: ${how}`)
    if (how === "overwrite") {
      replacing = true
      void doc.overwrite()
      await clock.pass(500)
    } else if (how === "keep") {
      doc.keepMine()
      replacing = true
      user("type", () => insert(token("u")))
    } else {
      const { text } = doc.state.get()
      const unsent = typedIn(textOf(it.real.state.doc)).filter((one) => !brokenUp(one, decoded(text)))
      const before = doc.reload()
      const had = new Set(mine)
      const now = new Set([...typedIn(doc.state.get().text), ...unsent])
      mine = new Set([...mine].filter((one) => now.has(one)))
      for (const one of had) if (!mine.has(one)) agentRemoved.add(one)
      removeHalves(decoded(text), decoded(doc.state.get().text))
      if (how === "undo reload" && before) {
        await clock.pass(below(60))
        doc.undoReload(before)
        for (const one of typedIn(text)) if (had.has(one)) mine.add(one)
        replacing = true
      }
    }
  }

  const check = () => {
    if (broken) throw broken
    const all = `${textOf(it.real.state.doc)}\n${doc.state.get().text}\n${disk.text}`
    const here = new Set(tokens(all))
    const lost = [...mine].filter((one) => !here.has(one) && !brokenUp(one, decoded(all)))
    if (lost.length) fail(`lost ${lost.join(" ")}`)
  }
  const quiet = async () => {
    flaky = false
    disk.unreadable = false
    disk.locked = false
    if (disk.gone) disk.rev++
    disk.gone = false
    for (let i = 0; i < 12; i++) {
      void doc.refresh()
      await clock.pass(6000)
      const { conflict, locked } = doc.state.get()
      if (conflict || locked) await answer()
      else if (doc.state.get().held) {
        user("type", () => insert(token("u")))
      } else if (doc.state.get().disk?.rev === String(disk.rev) && doc.state.get().text === disk.text) break
    }
    flaky = true
    check()
    if (doc.state.get().text !== disk.text) fail("the document and the file differ once quiet")
    const onDisk = new Set(tokens(disk.text))
    const lost = [...mine].filter((one) => !onDisk.has(one) && !brokenUp(one, decoded(disk.text)))
    if (lost.length) fail(`not in the file: ${lost.join(" ")}`)
    const twice = tokens(disk.text).filter((one, i, all) => all.indexOf(one) !== i && !twoVersions.has(one))
    if (twice.length) note("kept twice", twice.join(" "))
    const opened = new MarkdownDocument(it.real.schema).open(disk.text)
    const inFile = "nodes" in opened ? opened.nodes : []
    const words = (nodes: readonly PmNode[]) => nodes.flatMap((node) => tokens(textOf(node))).join(" ")
    if (words(childrenOf(it.real.state.doc)) !== words(inFile)) fail("the words are in another order than in the file")
    touched = new Set()
    moved = new Set()
    changed = new Set()
    twoVersions = new Set(tokens(disk.text).filter((one, i, all) => all.indexOf(one) !== i))
    replacing = false
  }

  try {
    disk.text = `---\nowner: ${word()}\n---\n\n${fresh.map((one) => one()).join("\n\n")}\n\n[ref]: https://a.b\n`
    await openAgain()
    for (round = 1; round <= rounds; round++) {
      for (let n = 1 + below(6); n > 0; n--) {
        await edit()
        if (chance(0.35)) await agent()
        if (chance(0.5)) await clock.pass(pick([10, 100, 200, 900, 2500]))
        if (chance(0.3)) void doc.refresh()
        if (chance(0.04)) await reopen()
        if (chance(0.2)) await answer()
        await trouble(disk, random, clock, note)
        check()
      }
      await quiet()
    }
    return { did }
  } catch (err) {
    if (err === broken) throw err
    throw new Error(`seed ${seed}, round ${round}: ${err}`, { cause: err })
  } finally {
    clock.restore()
    putBack()
  }
}
