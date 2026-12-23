import { Editor } from "@tiptap/core"
import { schemaExtensions } from "../../src/editor/rich/schema.ts"
import { RichSync } from "../../src/editor/rich/sync.ts"
import type { TextDoc } from "../../src/editor/text-doc.ts"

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
  const ended: (() => void)[] = []
  const typing = { composing: false }
  let gone = false
  real.on("destroy", () => {
    gone = true
  })
  const view = {
    updateState: (state: typeof real.state) => real.view.updateState(state),
    dispatch: (tr: typeof real.state.tr) => real.view.dispatch(tr),
    dom: { children: [], addEventListener: (_: string, run: () => void) => void ended.push(run) },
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
  const sync = new RichSync(editor as unknown as Editor, doc, () => null, beginningFirst)
  return { real, typing, sync, composed: () => ended.map((run) => run()) }
}
