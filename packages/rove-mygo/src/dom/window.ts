import { Doc } from "./document.ts"
import { El } from "./element.ts"
import { Ev, Target } from "./events.ts"
import { Dialog, Field, Form, Img, Media } from "./fields.ts"
import { Mut } from "./mutation.ts"
import { Comment, Nd, Txt } from "./node.ts"
const G = globalThis as any

const evs =
  "UIEvent MouseEvent PointerEvent KeyboardEvent InputEvent FocusEvent WheelEvent CompositionEvent ClipboardEvent DragEvent TouchEvent CustomEvent MessageEvent StorageEvent ToggleEvent AnimationEvent TransitionEvent SubmitEvent PopStateEvent CloseEvent ErrorEvent ProgressEvent"

for (const n of evs.split(" "))
  G[n] = class extends Ev {
    detail: any = (this as any).detail ?? null
  }

Object.assign(G, {
  Event: Ev,
  EventTarget: Target,
  Node: Nd,
  Element: El,
  HTMLElement: El,
  SVGElement: class {},
  Text: Txt,
  Comment,
  Document: Doc,
  DocumentFragment: class {},
  ShadowRoot: class {},
  MutationObserver: Mut,
  HTMLTextAreaElement: Field,
  HTMLInputElement: Field,
  HTMLDialogElement: Dialog,
  HTMLFormElement: Form,
  HTMLImageElement: Img,
  HTMLMediaElement: Media,
  HTMLVideoElement: Media,
  HTMLAudioElement: Media,
  HTMLIFrameElement: class {},
  HTMLCanvasElement: class {},
  HTMLAnchorElement: class {},
  HTMLButtonElement: class {},
  HTMLDetailsElement: class {},
  HTMLFieldSetElement: class {},
  KeyframeEffect: class {},
})
G.NodeFilter = { SHOW_ALL: 0xffffffff, SHOW_ELEMENT: 1, SHOW_TEXT: 4 }
G.DOMRect = class {
  constructor(
    public x = 0,
    public y = 0,
    public width = 0,
    public height = 0,
  ) {}
  get left() {
    return this.x
  }
  get top() {
    return this.y
  }
  get right() {
    return this.x + this.width
  }
  get bottom() {
    return this.y + this.height
  }
  toJSON() {
    return { x: this.x, y: this.y, width: this.width, height: this.height }
  }
}
G.Animation = class extends Target {}
G.CSSAnimation = class extends G.Animation {}
G.CSSTransition = class extends G.Animation {}

for (const [n, t] of [
  ["HTMLAnchorElement", "a"],
  ["HTMLButtonElement", "button"],
  ["HTMLIFrameElement", "iframe"],
  ["HTMLCanvasElement", "canvas"],
  ["HTMLDetailsElement", "details"],
  ["HTMLTextAreaElement", "textarea"],
  ["HTMLInputElement", "input"],
  ["HTMLSelectElement", "select"],
] as const) {
  const C = t === "textarea" || t === "input" || t === "select" ? class extends Field {} : class {}
  Object.defineProperty(C, Symbol.hasInstance, { value: (x: any) => x?.localName === t })
  G[n] = C
}

Object.defineProperty(G.SVGElement, Symbol.hasInstance, { value: (x: any) => x?.namespaceURI?.endsWith("svg") })

G.visualViewport = Object.defineProperties(new Target(), {
  width: { get: () => G.innerWidth },
  height: { get: () => G.innerHeight },
  offsetTop: { value: 0 },
  offsetLeft: { value: 0 },
  pageTop: { value: 0 },
  pageLeft: { value: 0 },
  scale: { value: 1 },
})

G.AbortController = class {
  signal: any = Object.assign(new Target(), {
    aborted: false,
    reason: undefined,
    throwIfAborted() {
      if (this.aborted) throw this.reason
    },
  })
  abort(why?: any) {
    if (this.signal.aborted) return
    this.signal.aborted = true
    this.signal.reason = why ?? Object.assign(new Error("aborted"), { name: "AbortError" })
    this.signal.dispatchEvent(new Ev("abort"))
  }
}

G.AbortSignal = {
  timeout: (ms: number) => {
    const c = new G.AbortController()
    setTimeout(() => c.abort(Object.assign(new Error("timed out"), { name: "TimeoutError" })), ms)
    return c.signal
  },
  any: (l: any[]) => {
    const c = new G.AbortController()
    for (const x of l) x.aborted ? c.abort(x.reason) : x.addEventListener("abort", () => c.abort(x.reason))
    return c.signal
  },
}
