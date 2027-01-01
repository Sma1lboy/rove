import { reopenScript } from "@sma1lboy/rove-core/lib/pure/preview/preview-pass.ts"
import type { Place } from "../../lib/kept/scroll-hold.ts"
import type { PickedElement } from "../browser-pick-page.ts"
import type { FrameMove } from "../browser-tabs.ts"
import type { Drawing } from "../draw/desk.ts"
import type { DrawAsk } from "../draw/page.ts"
import { drawingOf } from "../draw/raster.ts"
import type { PreviewGrant } from "../local-proxy-client.ts"
import { type HearMarks, type MarkLine, markSaidOf } from "../markup/mark-line.ts"
import { type ToPage, runPageAgent } from "./page-agent.ts"
import { type OnLeave, keepPage, pickedOf } from "./page-keeper.ts"
import type { ServedPreview } from "./relay-serve.ts"

const LOOK_MS = 50
const SILENT_MS = 8000
const DRAW_MS = 8000
const NO_ANSWER_MS = 6000
const MOST_SAID = 600

export type PreviewTrouble = "port" | "cookies" | "away" | "calls"

export interface PreviewWatch {
  readonly origin: string
  readonly own?: {
    readonly ticket: string
    readonly asked: number
    readonly renew: () => Promise<PreviewGrant>
  }
  readonly admit?: (nonce: unknown) => Promise<ServedPreview & { readonly proof: object }>
  readonly onTrouble: (what: PreviewTrouble) => void
}

export interface FrameLink {
  readonly canPick: () => boolean
  readonly pick: () => Promise<PickedElement | null>
  readonly cancelPick: () => void
  readonly mark: (hear: HearMarks) => MarkLine
  readonly draw: (asked: DrawAsk) => Promise<Drawing | null>
  readonly renewed: (ticket: string) => void
  readonly stop: () => void
}

type Send = (
  asked: ToPage | { readonly ticket: string } | { readonly run: string } | { readonly follows: true },
) => void

const links = new WeakMap<HTMLIFrameElement, FrameLink>()

export const linkOf = (frame: HTMLIFrameElement | null): FrameLink | undefined => (frame ? links.get(frame) : undefined)

function pageDocument(frame: HTMLIFrameElement): Document | null {
  try {
    const win = frame.contentWindow
    const doc = win?.document
    if (!win || !doc?.documentElement) return null
    return "__rovePortProxy" in win || /^\/__port\/[^/]+(\/|$)/.test(win.location.pathname) ? doc : null
  } catch {
    return null
  }
}

interface Page {
  readonly connected: (send: Send) => void
  readonly said: (raw: unknown, send: Send) => void
  readonly left: () => void
}

function watchOwn(frame: HTMLIFrameElement, page: Page): () => void {
  let old = frame.contentDocument
  let doc: Document | null = null
  let looking: ReturnType<typeof setInterval> | undefined
  let letGo = () => {}
  const adopt = () => {
    const next = pageDocument(frame)
    const win = next?.defaultView
    if (!next || !win || next === doc || next === old) return
    clearInterval(looking)
    doc = next
    const send: Send = (asked) => {
      if ("draw" in asked)
        void import("../draw/page.ts")
          .then(({ drawPage }) => drawPage(win, asked.draw))
          .catch(() => null)
          .then((drawn) => page.said({ drawn, n: asked.n }, send))
      else queueMicrotask(() => "ticket" in asked || "run" in asked || "follows" in asked || agent.hear(asked))
    }
    page.connected(send)
    const agent = runPageAgent(win, (said) => page.said(said, send))
    const onLeave = () => {
      letGo()
      old = doc
      doc = null
      look()
    }
    win.addEventListener("pagehide", onLeave)
    letGo = () => {
      page.left()
      agent.stop()
      win.removeEventListener("pagehide", onLeave)
      letGo = () => {}
    }
  }
  const look = () => {
    clearInterval(looking)
    looking = setInterval(adopt, LOOK_MS)
  }
  const onLoad = () => {
    adopt()
    clearInterval(looking)
  }
  look()
  frame.addEventListener("load", onLoad)
  return () => {
    clearInterval(looking)
    letGo()
    frame.removeEventListener("load", onLoad)
  }
}

function lineOn(to: MessagePort, page: Page): Send {
  let drawer: Promise<void> | null = null
  const send: Send = (said) => {
    if (!("draw" in said)) return to.postMessage(said)
    drawer ??= import("./page-agent-source.ts")
      .then(({ pageDrawSource }) => pageDrawSource())
      .then((run) => to.postMessage({ run }))
    drawer.then(
      () => to.postMessage(said),
      () => {
        drawer = null
        page.said({ drawn: null, n: said.n }, send)
      },
    )
  }
  to.onmessage = (e) => page.said(e.data, send)
  return send
}

const runAgent = (send: Send): void =>
  void import("./page-agent-source.ts")
    .then(({ pageAgentSource }) => pageAgentSource())
    .then((run) => send({ run }))
    .catch(() => {})

function watchOther(frame: HTMLIFrameElement, preview: PreviewWatch, page: Page): () => void {
  const { origin, own, admit } = preview
  let heard = false
  let over = false
  let entered = false
  let checked = false
  let port: MessagePort | null = null
  let served: ServedPreview | null = null
  const drop = () => {
    page.left()
    port?.close()
    port = null
  }
  const checkPort = () => {
    clearTimeout(silent)
    if (heard || over) return
    if (admit) preview.onTrouble("away")
    if (!own) return
    void own.renew().then(
      (now) => !heard && !over && now.asked === own.asked && preview.onTrouble("port"),
      () => {},
    )
  }
  const silent = setTimeout(checkPort, SILENT_MS)
  const connect = (to: MessagePort) => {
    drop()
    port = to
    const send = lineOn(to, page)
    send({ follows: true })
    page.connected(send)
    if (own && !entered) {
      const again = checked
      entered = again
      checked = true
      void own.renew().then(
        ({ ticket }) => send(again ? { ticket } : { run: reopenScript(ticket) }),
        () => {},
      )
    }
    runAgent(send)
  }
  const onMessage = (e: MessageEvent<{ readonly type?: unknown; readonly nonce?: unknown } | null>) => {
    if (e.source === null || e.source !== frame.contentWindow || e.origin !== origin) return
    heard = true
    const type = e.data?.type
    if (type === "rove.preview.page" && e.ports[0]) connect(e.ports[0])
    else if (type === "rove.preview.refused" || type === "rove.preview.noworker") preview.onTrouble("cookies")
    else if (type === "rove.preview.calls") preview.onTrouble("calls")
    else if (type === "rove.preview.unproven") preview.onTrouble("away")
    else if (type === "rove.preview.outer" && admit) {
      drop()
      served?.stop()
      void admit(e.data?.nonce).then(
        ({ proof, ...next }) => {
          if (over) return next.stop()
          served?.stop()
          served = next
          frame.contentWindow?.postMessage({ type: "rove.preview.accept", ...proof }, origin, [next.port])
        },
        () => over || preview.onTrouble("away"),
      )
    } else if (type === "rove.preview.open" && own) {
      entered = true
      drop()
      void own.renew().then(
        ({ ticket }) => frame.contentWindow?.postMessage({ type: "rove.preview.ticket", ticket }, origin),
        () => {},
      )
    }
  }
  window.addEventListener("message", onMessage)
  if (!admit) frame.addEventListener("load", checkPort)
  return () => {
    over = true
    served?.stop()
    clearTimeout(silent)
    drop()
    window.removeEventListener("message", onMessage)
    frame.removeEventListener("load", checkPort)
  }
}

export function linkFrame(
  frame: HTMLIFrameElement,
  tabUrl: string,
  prefix: string,
  preview: PreviewWatch | null,
  onMove: (from: string, url: string, how: FrameMove) => void,
  onLeave: OnLeave,
): FrameLink {
  const keeper = keepPage(tabUrl, prefix, onMove, onLeave)
  return linkPage(frame, keeper, (page) => (preview ? watchOther(frame, preview, page) : watchOwn(frame, page)))
}

export function linkFile(frame: HTMLIFrameElement): FrameLink & { readonly shown: () => void } {
  let wanted = false
  let there = false
  let port: MessagePort | null = null
  let lined = (_: MessagePort) => {}
  let left = () => {}
  let silent = () => {}
  let late: ReturnType<typeof setTimeout> | undefined
  const expect = () => {
    clearTimeout(late)
    late = setTimeout(() => silent(), NO_ANSWER_MS)
  }
  const connect = () => {
    if (!wanted || !there || port) return
    expect()
    const { port1, port2 } = new MessageChannel()
    port = port1
    lined(port1)
    frame.contentWindow?.postMessage({ rove: "line" }, "*", [port2])
  }
  const link = linkPage(frame, null, (page) => {
    lined = (to) => {
      const send = lineOn(to, page)
      const said = to.onmessage
      let count = 0
      let from = performance.now()
      to.onmessage = (e) => {
        const now = performance.now()
        if (now - from > 1000) [from, count] = [now, 0]
        if (++count <= MOST_SAID) return said?.call(to, e)
        to.close()
        page.left()
        silent()
      }
      page.connected(send)
      runAgent(send)
    }
    left = page.left
    return () => {
      clearTimeout(late)
      port?.close()
    }
  })
  const mark: FrameLink["mark"] = (hear) => {
    const line = link.mark((said) => {
      if (said === "here") clearTimeout(late)
      hear(said)
    })
    silent = () => wanted && hear("silent")
    wanted = true
    if (port) expect()
    connect()
    return {
      ...line,
      stop: () => {
        wanted = false
        clearTimeout(late)
        line.stop()
      },
    }
  }
  const made = {
    ...link,
    mark,
    shown: () => {
      there = true
      if (port) left()
      port?.close()
      port = null
      connect()
    },
  }
  links.set(frame, made)
  return {
    ...made,
    stop: () => {
      if (links.get(frame) === made) links.delete(frame)
      link.stop()
    },
  }
}

function linkPage(
  frame: HTMLIFrameElement,
  keeper: ReturnType<typeof keepPage> | null,
  watch: (page: Page) => () => void,
): FrameLink {
  let send: Send | null = null
  let ready = false
  let marking: HearMarks | null = null
  let picking: ((picked: PickedElement | null) => void) | null = null
  let drawing: { readonly n: number; readonly done: (drawn: Drawing | null) => void } | null = null
  let asks = 0
  const settle = (picked: PickedElement | null) => {
    picking?.(picked)
    picking = null
  }
  const page: Page = {
    connected: (to) => {
      settle(null)
      send = to
    },
    left: () => {
      settle(null)
      drawing?.done(null)
      send = null
      ready = false
      marking?.("gone")
    },
    said: (raw, to) => {
      if (raw && typeof raw === "object" && "left" in raw) return page.left()
      if (raw && typeof raw === "object" && "picked" in raw)
        return settle(pickedOf(raw.picked, { width: frame.clientWidth, height: frame.clientHeight }))
      if (raw && typeof raw === "object" && "drawn" in raw) {
        if (drawing && "n" in raw && raw.n === drawing.n) drawing.done(drawingOf(raw.drawn))
        return
      }
      if (raw && typeof raw === "object" && "marked" in raw) {
        const said = markSaidOf(raw.marked)
        if (said) marking?.(said)
        return
      }
      if (raw && typeof raw === "object" && "at" in raw) {
        ready = true
        marking?.("here")
      }
      keeper?.hear(raw, frame.clientHeight > 0, (hold: Place) => to({ hold }))
    },
  }
  const unwatch = watch(page)
  if (keeper) window.addEventListener("pagehide", keeper.flush)
  const link: FrameLink = {
    canPick: () => send !== null,
    pick: () => {
      settle(null)
      if (!send) return Promise.resolve(null)
      const picked = new Promise<PickedElement | null>((resolve) => {
        picking = resolve
      })
      send({ pick: true })
      return picked
    },
    cancelPick: () => {
      send?.({ pick: false })
      settle(null)
    },
    mark: (hear) => {
      marking = hear
      if (ready) queueMicrotask(() => marking === hear && ready && hear("here"))
      return {
        ask: (mark) => send?.({ mark }),
        stop: () => {
          if (marking !== hear) return
          marking = null
          send?.({ mark: { stop: true } })
        },
      }
    },
    draw: (asked) => {
      drawing?.done(null)
      const to = send
      if (!to) return Promise.resolve(null)
      return new Promise((resolve) => {
        const n = ++asks
        const done = (drawn: Drawing | null) => {
          clearTimeout(late)
          if (drawing?.n === n) drawing = null
          resolve(drawn)
        }
        const late = setTimeout(done, DRAW_MS, null)
        drawing = { n, done }
        to({ draw: asked, n })
      })
    },
    renewed: (ticket) => send?.({ ticket }),
    stop: () => {
      if (links.get(frame) === link) links.delete(frame)
      unwatch()
      if (!keeper) return
      keeper.flush()
      window.removeEventListener("pagehide", keeper.flush)
    },
  }
  links.set(frame, link)
  return link
}
