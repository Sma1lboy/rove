import type {
  DesktopBrowserBridge,
  DesktopBrowserHandoffEvent,
  DesktopBrowserTabInfo,
} from "@web/browser/desktop-browser.ts"
import { isLoopbackHost } from "@web/browser/browser-url.ts"
import { hooks } from "../dom/hooks.ts"
import { onHostEvent } from "../host/events.ts"
import { ask, bridgeOrigin, newPage, showIn } from "./webview-page.ts"

const G = globalThis as any
type Info = { -readonly [K in keyof DesktopBrowserTabInfo]: DesktopBrowserTabInfo[K] }
interface Tab {
  page: number
  el: any
  info: Info
}

const tabs = new Map<string, Tab>()
const answers = new Map<number, { ok: (value: any) => void; no: (error: Error) => void }>()
let asked = 0
let made = 0

function hub<T>() {
  const all = new Set<(value: T) => void>()
  return {
    on: (hear: (value: T) => void) => {
      all.add(hear)
      return () => void all.delete(hear)
    },
    tell: (value: T) => {
      for (const hear of [...all]) hear(value)
    },
  }
}

const state = hub<DesktopBrowserTabInfo>()
const handoffs = hub<DesktopBrowserHandoffEvent>()
const closed = hub<{ id: string; panelKey?: string }>()

const local = (host: string) => isLoopbackHost(host.toLowerCase()) || /^(0\.0\.0\.0|\[::\])$/.test(host)

// The desktop app's rule: other people's pages, never Rove's own address. The
// app decides (webview_address.go); this answers the common spellings at once.
function checked(raw: string) {
  const url = new G.URL(raw)
  if (!/^https?:$/.test(url.protocol)) throw new Error(`only http and https are allowed: ${raw}`)
  const own = new G.URL(bridgeOrigin())
  const same = url.hostname === own.hostname || (local(url.hostname) && local(own.hostname))
  if (same && url.port === own.port) throw new Error("cannot open Rove's own address inside the embedded browser")
  return url.href as string
}

function tabOf(id: string) {
  const tab = tabs.get(id)
  if (!tab) throw new Error(`no browser tab ${id}`)
  return tab
}

const question = (op: string, id: string, more: object) =>
  new Promise<any>((ok, no) => {
    const { page } = tabOf(id)
    answers.set(++asked, { ok, no })
    ask(op, page, { req: asked, ...more })
  })

function openTab(panelKey: string, taskId: string | undefined, url: string): Tab {
  const page = newPage()
  const id = `b-${++made}`
  const el = G.document.createElement("native-web")
  el.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%"
  showIn(el, page)
  const info: Info = {
    id,
    panelKey,
    ...(taskId ? { taskId } : {}),
    url,
    title: "",
    loading: !!url,
    canGoBack: false,
    canGoForward: false,
    visible: true,
    active: true,
    owner: "human",
  }
  const tab = { page, el, info }
  tabs.set(id, tab)
  ask("tab", page, { origin: bridgeOrigin(), url })
  return tab
}

function close(tab: Tab) {
  tabs.delete(tab.info.id)
  tab.el.remove()
  ask("end", tab.page)
  closed.tell({ id: tab.info.id, panelKey: tab.info.panelKey })
}

async function go(id: string, what: { url: string } | { go: string }) {
  const tab = tabOf(id)
  if ("url" in what) {
    const url = checked(what.url)
    ask("go", tab.page, { url })
    tab.info = { ...tab.info, url, loading: true }
  } else ask("go", tab.page, what)
  return tab.info
}

const none = () => () => {}

// The same bridge the desktop app gives rove-web. A page is drawn in the panel's
// own box here, so layout places it, hides it and lets menus cover it: bounds
// and visibility need no telling.
const bridge: DesktopBrowserBridge = {
  attach: async ({ panelKey, taskId, url }) => {
    const was = [...tabs.values()].find((tab) => tab.info.panelKey === panelKey)
    return (was ?? openTab(panelKey, taskId, url ? checked(url) : "")).info
  },
  setBounds: async () => {},
  setVisible: async () => {},
  navigate: (id, url) => go(id, { url }),
  goBack: (id) => go(id, { go: "back" }),
  goForward: (id) => go(id, { go: "forward" }),
  reload: (id) => go(id, { go: "reload" }),
  closeByPanelKey: async (panelKey) => {
    const tab = [...tabs.values()].find((one) => one.info.panelKey === panelKey)
    if (tab) close(tab)
    return !!tab
  },
  handoff: async (id, owner, reason) => {
    const tab = tabOf(id)
    const previousOwner = tab.info.owner
    const next = owner ?? (previousOwner === "agent" ? "human" : "agent")
    const at = Date.now()
    tab.info = { ...tab.info, owner: next, handoffReason: reason, handoffAt: at }
    const { panelKey, taskId, url, title } = tab.info
    const event = { id, panelKey, taskId, url, title, owner: next, previousOwner, ...(reason ? { reason } : {}), at }
    state.tell(tab.info)
    handoffs.tell(event)
    return event
  },
  capture: (id) => question("shot", id, {}),
  evaluate: (id, script, focus = false) => question("eval", id, { script, focus }),
  onState: state.on,
  onHandoff: handoffs.on,
  onFocus: none,
  onClosed: closed.on,
}

export function install() {
  if (!G.__url) return
  G.roveDesktop = { browser: bridge }
  const { attr } = hooks
  hooks.attr = (el: any, name) => {
    attr(el, name)
    if (name !== "data-native-browser") return
    const tab = tabs.get(el.at.get(name))
    if (tab) el.prepend(tab.el)
    else for (const child of el.children) if (child.localName === "native-web") child.remove()
  }
  const byPage = (page: number) => [...tabs.values()].find((tab) => tab.page === page)
  onHostEvent("web-state", ({ id, url, title, loading, back, forward }) => {
    const tab = byPage(id)
    if (!tab) return
    tab.info = { ...tab.info, url: url || tab.info.url, title, loading, canGoBack: back, canGoForward: forward }
    state.tell(tab.info)
  })
  onHostEvent("web-close", ({ id }) => {
    const tab = byPage(id)
    if (tab) close(tab)
  })
  onHostEvent("web-answer", ({ req, value, error }) => {
    const waiting = answers.get(req)
    answers.delete(req)
    if (error) waiting?.no(new Error(error))
    else waiting?.ok(value)
  })
}
