import { Editor } from "@tiptap/core"
import { schemaExtensions } from "../../src/editor/rich/schema.ts"
import { RichSync } from "../../src/editor/rich/sync.ts"
import { TextDoc, type TextSource } from "../../src/editor/text-doc.ts"
import { textDrafts } from "../../src/editor/text-drafts.ts"
import { storage } from "../fixtures/draft-storage.ts"

export function fakeNavigator(): () => void {
  const before = Object.getOwnPropertyDescriptor(globalThis, "navigator")
  const value = { platform: "MacIntel", userAgent: "test", language: "en" }
  Object.defineProperty(globalThis, "navigator", { configurable: true, value })
  return () => void (before && Object.defineProperty(globalThis, "navigator", before))
}

export function mount(doc: TextDoc, beginningFirst = false) {
  const real = new Editor({
    element: null,
    injectCSS: false,
    content: { type: "doc", content: [{ type: "paragraph" }] },
    extensions: schemaExtensions(),
  })
  real.view.updateState(real.state.reconfigure({ plugins: real.extensionManager.plugins }))
  const heard: [string, () => void][] = []
  const typing = { composing: false }
  let gone = false
  real.on("destroy", () => {
    gone = true
  })
  const view = {
    updateState: (state: typeof real.state) => real.view.updateState(state),
    dispatch: (tr: typeof real.state.tr) => real.view.dispatch(tr),
    dom: { children: [], addEventListener: (name: string, run: () => void) => void heard.push([name, run]) },
    get composing() {
      return typing.composing
    },
  }
  const editor = {
    schema: real.schema,
    view,
    get isDestroyed() {
      return gone
    },
    on: real.on.bind(real),
    get state() {
      return real.state
    },
  }
  const say = (event: string) => {
    for (const [name, run] of heard) if (name === event) run()
  }
  const sync = new RichSync(editor as unknown as Editor, doc, () => null, beginningFirst)
  return { real, typing, sync, composed: () => say("compositionend"), composes: () => say("compositionstart") }
}

export async function open(text: string, beginningFirst = false) {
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
