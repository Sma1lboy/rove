import { type RefObject, useCallback, useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { panelExpanded, panelWidth } from "../panels/panel-layout.ts"
import { railFolded, railWidth } from "../rail/rail-layout.ts"
import { dialog, layoutMoving, menu, toast } from "../ui.ts"
import { browserHost } from "./browser-tabs.ts"
import {
  type DesktopBrowserActionEvent,
  type DesktopBrowserBounds,
  type DesktopBrowserBridge,
  type DesktopBrowserTabInfo,
  browserPanelKey,
  clearNativeTabTitle,
  desktopBrowser,
  notifyOverlayChange,
  setNativeTabTitle,
  takeAdoptedTab,
  watchOverlayOcclusion,
  watchRendererFocus,
} from "./desktop-browser.ts"

export interface NativeBrowserHandle {
  readonly state: DesktopBrowserTabInfo | null
  readonly activity: DesktopBrowserActionEvent | null
  navigate(url: string): void
  goBack(): void
  goForward(): void
  reload(): void
  toggleHandoff(): void
  captureDataUrl(): Promise<string>
}

export function sameTabInfo(a: DesktopBrowserTabInfo | null, b: DesktopBrowserTabInfo | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.id === b.id &&
    a.panelKey === b.panelKey &&
    a.taskId === b.taskId &&
    a.url === b.url &&
    a.title === b.title &&
    a.loading === b.loading &&
    a.canGoBack === b.canGoBack &&
    a.canGoForward === b.canGoForward &&
    a.visible === b.visible &&
    a.active === b.active &&
    a.owner === b.owner &&
    a.handoffReason === b.handoffReason &&
    a.handoffAt === b.handoffAt
  )
}

export function humanizeTabTarget(info: {
  readonly title?: string
  readonly url?: string
  readonly id: string
}): string {
  const title = info.title?.trim()
  if (title) return title
  if (info.url) {
    const host = browserHost(info.url)
    if (host) return host
  }
  return t("panel.browser")
}

const ACTIVITY_TTL_MS = 1800

function observeStageBounds(
  bridge: DesktopBrowserBridge,
  tabId: string,
  el: HTMLDivElement,
  visibleRef: { current: boolean },
): () => void {
  let frame = 0
  let moveLoop = 0
  let prev: DesktopBrowserBounds | null = null
  const hideOnce = () => {
    if (!visibleRef.current) return
    visibleRef.current = false
    void bridge.setVisible(tabId, false).catch(() => {})
  }
  const sync = () => {
    frame = 0
    const r = el.getBoundingClientRect()
    const next: DesktopBrowserBounds = {
      x: Math.round(r.left),
      y: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
    }
    if (next.width <= 0 || next.height <= 0) {
      if (prev !== null) {
        prev = null
        hideOnce()
      }
      return
    }
    if (
      visibleRef.current &&
      prev &&
      prev.x === next.x &&
      prev.y === next.y &&
      prev.width === next.width &&
      prev.height === next.height
    ) {
      return
    }
    prev = next
    visibleRef.current = true
    void bridge.setBounds(tabId, next).catch(() => {})
  }
  const schedule = () => {
    if (frame) return
    frame = requestAnimationFrame(sync)
  }
  const trackMotion = () => {
    cancelAnimationFrame(moveLoop)
    if (layoutMoving.get() === null) {
      schedule()
      return
    }
    const step = () => {
      sync()
      if (layoutMoving.get() !== null) moveLoop = requestAnimationFrame(step)
      else moveLoop = 0
    }
    moveLoop = requestAnimationFrame(step)
  }
  schedule()
  const resize = new ResizeObserver(schedule)
  resize.observe(el)
  if (el.parentElement) resize.observe(el.parentElement)
  const appEl = el.closest(".app")
  if (appEl) resize.observe(appEl)
  const offWidth = railWidth.subscribe(schedule)
  const offFolded = railFolded.subscribe(schedule)
  const offPanelW = panelWidth.subscribe(schedule)
  const offPanelExp = panelExpanded.subscribe(schedule)
  const offMoving = layoutMoving.subscribe(trackMotion)
  appEl?.addEventListener("transitionend", schedule)
  window.addEventListener("resize", schedule)
  return () => {
    cancelAnimationFrame(frame)
    cancelAnimationFrame(moveLoop)
    resize.disconnect()
    offWidth()
    offFolded()
    offPanelW()
    offPanelExp()
    offMoving()
    appEl?.removeEventListener("transitionend", schedule)
    window.removeEventListener("resize", schedule)
    hideOnce()
  }
}

function useNativeBrowserActions(
  bridge: DesktopBrowserBridge | null,
  idRef: RefObject<string | null>,
  lastNativeUrlRef: { current: string | null },
  pendingUrlRef: { current: string | null },
  owner: DesktopBrowserTabInfo["owner"] | undefined,
  commitState: (info: DesktopBrowserTabInfo) => void,
) {
  const navigate = useCallback(
    (nextUrl: string) => {
      const id = idRef.current
      if (!bridge || !id) return
      if (nextUrl === lastNativeUrlRef.current || nextUrl === pendingUrlRef.current) return
      pendingUrlRef.current = nextUrl
      lastNativeUrlRef.current = nextUrl
      void bridge
        .navigate(id, nextUrl)
        .then((info) => commitState(info))
        .catch(() => {
          if (pendingUrlRef.current === nextUrl) pendingUrlRef.current = null
        })
    },
    [bridge, idRef, lastNativeUrlRef, pendingUrlRef, commitState],
  )

  const goBack = useCallback(() => {
    const id = idRef.current
    if (!bridge || !id) return
    pendingUrlRef.current = null
    void bridge
      .goBack(id)
      .then((info) => commitState(info))
      .catch(() => {})
  }, [bridge, idRef, pendingUrlRef, commitState])

  const goForward = useCallback(() => {
    const id = idRef.current
    if (!bridge || !id) return
    pendingUrlRef.current = null
    void bridge
      .goForward(id)
      .then((info) => commitState(info))
      .catch(() => {})
  }, [bridge, idRef, pendingUrlRef, commitState])

  const reload = useCallback(() => {
    const id = idRef.current
    if (!bridge || !id) return
    void bridge
      .reload(id)
      .then((info) => commitState(info))
      .catch(() => {})
  }, [bridge, idRef, commitState])

  const toggleHandoff = useCallback(() => {
    const id = idRef.current
    if (!bridge || !id) return
    const nextOwner = owner === "agent" ? "human" : "agent"
    void bridge
      .handoff(id, nextOwner)
      .then((event) => {
        const label = humanizeTabTarget(event)
        toast(t(event.owner === "agent" ? "browser.handedToAgent" : "browser.handedToHuman", { id: label }), "info")
      })
      .catch(() => {})
  }, [bridge, idRef, owner])

  const captureDataUrl = useCallback(async () => {
    const id = idRef.current
    if (!bridge || !id) throw new Error("native browser tab is not ready")
    const base64 = await bridge.capture(id)
    return `data:image/png;base64,${base64}`
  }, [bridge, idRef])

  return { navigate, goBack, goForward, reload, toggleHandoff, captureDataUrl }
}

export function useNativeBrowser(opts: {
  readonly taskId: string
  readonly tabId: string
  readonly url: string
  readonly enabled: boolean
  readonly shown: boolean
  readonly hidden?: boolean
  readonly paused: boolean
  readonly stage: RefObject<HTMLDivElement | null>
  readonly onUrlSync: (url: string) => void
}): NativeBrowserHandle | null {
  const bridge = desktopBrowser()
  const panelKey = browserPanelKey(opts.taskId, opts.tabId)
  const [state, setState] = useState<DesktopBrowserTabInfo | null>(null)
  const [activity, setActivity] = useState<DesktopBrowserActionEvent | null>(null)
  const [occluded, setOccluded] = useState(false)
  const idRef = useRef<string | null>(null)
  const urlRef = useRef(opts.url)
  urlRef.current = opts.url
  const lastNativeUrlRef = useRef<string | null>(null)
  const pendingUrlRef = useRef<string | null>(null)
  const visibleRef = useRef(false)
  const onUrlSyncRef = useRef(opts.onUrlSync)
  onUrlSyncRef.current = opts.onUrlSync
  const hasUrl = Boolean(opts.url)

  const commitState = useCallback((info: DesktopBrowserTabInfo) => {
    setState((prev) => (sameTabInfo(prev, info) ? prev : info))
  }, [])

  useEffect(() => {
    if (!bridge || !opts.enabled) return
    const offOcclusion = watchOverlayOcclusion(() => opts.stage.current?.getBoundingClientRect() ?? null, setOccluded)
    const offDialog = dialog.subscribe(notifyOverlayChange)
    const offMenu = menu.subscribe(notifyOverlayChange)
    const offFocus = watchRendererFocus(bridge)
    return () => {
      offOcclusion()
      offDialog()
      offMenu()
      offFocus()
    }
  }, [bridge, opts.enabled, opts.stage])

  useEffect(() => {
    if (!bridge || !opts.enabled || !hasUrl) return
    let live = true
    const initialUrl = urlRef.current
    const adoptTabId = takeAdoptedTab(panelKey)
    void bridge
      .attach({ panelKey, taskId: opts.taskId, url: initialUrl, ...(adoptTabId ? { adoptTabId } : {}) })
      .then((info) => {
        if (!live) return
        idRef.current = info.id
        setNativeTabTitle(panelKey, info.title)
        const liveHttpUrl = info.url && /^https?:\/\//i.test(info.url) ? info.url : ""
        if (liveHttpUrl) {
          lastNativeUrlRef.current = liveHttpUrl
          pendingUrlRef.current = null
          commitState(info)
          if (liveHttpUrl !== initialUrl) onUrlSyncRef.current(liveHttpUrl)
        } else {
          lastNativeUrlRef.current = initialUrl
          pendingUrlRef.current = initialUrl || null
          commitState(info)
          if (initialUrl && /^https?:\/\//i.test(initialUrl)) {
            void bridge.navigate(info.id, initialUrl).catch(() => {
              if (pendingUrlRef.current === initialUrl) pendingUrlRef.current = null
            })
          }
        }
      })
      .catch(() => {})
    return () => {
      live = false
      const id = idRef.current
      if (id && visibleRef.current) {
        visibleRef.current = false
        void bridge.setVisible(id, false).catch(() => {})
      }
    }
  }, [bridge, opts.enabled, opts.taskId, panelKey, hasUrl, commitState])

  useEffect(() => {
    const id = idRef.current
    if (!bridge || !opts.enabled || !id || !opts.url) return
    if (opts.url === lastNativeUrlRef.current || opts.url === pendingUrlRef.current) return
    pendingUrlRef.current = opts.url
    lastNativeUrlRef.current = opts.url
    void bridge
      .navigate(id, opts.url)
      .then((info) => commitState(info))
      .catch(() => {
        if (pendingUrlRef.current === opts.url) pendingUrlRef.current = null
      })
  }, [bridge, opts.enabled, opts.url, commitState])

  useEffect(() => {
    if (!bridge || !opts.enabled) return
    const offState = bridge.onState((info) => {
      if (info.panelKey !== panelKey && info.id !== idRef.current) return
      idRef.current = info.id
      setNativeTabTitle(panelKey, info.title)
      const pending = pendingUrlRef.current
      if (pending && info.loading && info.url !== pending) {
        commitState(info)
        return
      }
      if (pending && (info.url === pending || !info.loading)) pendingUrlRef.current = null
      if (info.url) lastNativeUrlRef.current = info.url
      commitState(info)
      if (info.url && /^https?:\/\//i.test(info.url) && info.url !== urlRef.current) {
        onUrlSyncRef.current(info.url)
      }
    })
    const offClosed = bridge.onClosed((payload) => {
      if (payload.id !== idRef.current && payload.panelKey !== panelKey) return
      idRef.current = null
      lastNativeUrlRef.current = null
      pendingUrlRef.current = null
      visibleRef.current = false
      clearNativeTabTitle(panelKey)
      setState(null)
    })
    let actionTimer = 0
    const offAction = bridge.onAction?.((ev) => {
      if (ev.id !== idRef.current) return
      setActivity(ev)
      window.clearTimeout(actionTimer)
      actionTimer = window.setTimeout(() => setActivity(null), ACTIVITY_TTL_MS)
    })
    return () => {
      offState()
      offClosed()
      offAction?.()
      window.clearTimeout(actionTimer)
    }
  }, [bridge, opts.enabled, panelKey, commitState])

  const tabId = state?.id ?? null
  const shouldShow = Boolean(bridge && opts.enabled && opts.shown && !opts.hidden && !opts.paused && !occluded && tabId)
  useEffect(() => {
    if (!bridge || !tabId) return
    const el = opts.stage.current
    if (!shouldShow || !el) {
      if (visibleRef.current) {
        visibleRef.current = false
        void bridge.setVisible(tabId, false).catch(() => {})
      }
      return
    }
    return observeStageBounds(bridge, tabId, el, visibleRef)
  }, [bridge, tabId, shouldShow, opts.stage])

  const actions = useNativeBrowserActions(bridge, idRef, lastNativeUrlRef, pendingUrlRef, state?.owner, commitState)
  if (!bridge) return null
  return { state, activity, ...actions }
}
