import { type RefObject, useCallback, useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { railFolded, railWidth } from "../rail/rail-layout.ts"
import { toast } from "../ui.ts"
import {
  type DesktopBrowserBounds,
  type DesktopBrowserBridge,
  type DesktopBrowserTabInfo,
  browserPanelKey,
  desktopBrowser,
  takeAdoptedTab,
  watchOverlayOcclusion,
} from "./desktop-browser.ts"

export interface NativeBrowserHandle {
  readonly state: DesktopBrowserTabInfo | null
  navigate(url: string): void
  goBack(): void
  goForward(): void
  reload(): void
  toggleHandoff(): void
  captureDataUrl(): Promise<string>
}

function observeStageBounds(bridge: DesktopBrowserBridge, tabId: string, el: HTMLDivElement): () => void {
  let frame = 0
  let prev: DesktopBrowserBounds | null = null
  const sync = () => {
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
        void bridge.setVisible(tabId, false).catch(() => {})
      }
      return
    }
    if (prev && prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height) {
      return
    }
    prev = next
    void bridge.setBounds(tabId, next).catch(() => {})
  }
  const schedule = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(sync)
  }
  sync()
  const resize = new ResizeObserver(schedule)
  resize.observe(el)
  if (el.parentElement) resize.observe(el.parentElement)
  const appEl = el.closest(".app")
  if (appEl) resize.observe(appEl)
  const offWidth = railWidth.subscribe(schedule)
  const offFolded = railFolded.subscribe(schedule)
  appEl?.addEventListener("transitionend", schedule)
  window.addEventListener("resize", schedule)
  return () => {
    cancelAnimationFrame(frame)
    resize.disconnect()
    offWidth()
    offFolded()
    appEl?.removeEventListener("transitionend", schedule)
    window.removeEventListener("resize", schedule)
    void bridge.setVisible(tabId, false).catch(() => {})
  }
}

function useNativeBrowserActions(
  bridge: DesktopBrowserBridge | null,
  idRef: RefObject<string | null>,
  lastNativeUrlRef: { current: string | null },
  owner: DesktopBrowserTabInfo["owner"] | undefined,
  setState: (info: DesktopBrowserTabInfo) => void,
) {
  const navigate = useCallback(
    (nextUrl: string) => {
      const id = idRef.current
      if (!bridge || !id) return
      lastNativeUrlRef.current = nextUrl
      void bridge
        .navigate(id, nextUrl)
        .then((info) => setState(info))
        .catch(() => {})
    },
    [bridge, idRef, lastNativeUrlRef, setState],
  )

  const goBack = useCallback(() => {
    const id = idRef.current
    if (!bridge || !id) return
    void bridge
      .goBack(id)
      .then((info) => setState(info))
      .catch(() => {})
  }, [bridge, idRef, setState])

  const goForward = useCallback(() => {
    const id = idRef.current
    if (!bridge || !id) return
    void bridge
      .goForward(id)
      .then((info) => setState(info))
      .catch(() => {})
  }, [bridge, idRef, setState])

  const reload = useCallback(() => {
    const id = idRef.current
    if (!bridge || !id) return
    void bridge
      .reload(id)
      .then((info) => setState(info))
      .catch(() => {})
  }, [bridge, idRef, setState])

  const toggleHandoff = useCallback(() => {
    const id = idRef.current
    if (!bridge || !id) return
    const nextOwner = owner === "agent" ? "human" : "agent"
    void bridge
      .handoff(id, nextOwner)
      .then((event) => {
        toast(t(event.owner === "agent" ? "browser.handedToAgent" : "browser.handedToHuman", { id: event.id }), "info")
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
  readonly paused: boolean
  readonly stage: RefObject<HTMLDivElement | null>
  readonly onUrlSync: (url: string) => void
}): NativeBrowserHandle | null {
  const bridge = desktopBrowser()
  const panelKey = browserPanelKey(opts.taskId, opts.tabId)
  const [state, setState] = useState<DesktopBrowserTabInfo | null>(null)
  const [occluded, setOccluded] = useState(false)
  const idRef = useRef<string | null>(null)
  const urlRef = useRef(opts.url)
  urlRef.current = opts.url
  const lastNativeUrlRef = useRef<string | null>(null)
  const onUrlSyncRef = useRef(opts.onUrlSync)
  onUrlSyncRef.current = opts.onUrlSync
  const hasUrl = Boolean(opts.url)

  useEffect(() => {
    if (!bridge) return
    return watchOverlayOcclusion(setOccluded)
  }, [bridge])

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
        lastNativeUrlRef.current = info.url || initialUrl
        setState(info)
        if (info.url && info.url !== initialUrl && !adoptTabId) {
          lastNativeUrlRef.current = initialUrl
          void bridge.navigate(info.id, initialUrl)
        }
      })
      .catch(() => {})
    return () => {
      live = false
      const id = idRef.current
      if (id) void bridge.setVisible(id, false).catch(() => {})
    }
  }, [bridge, opts.enabled, opts.taskId, panelKey, hasUrl])

  useEffect(() => {
    const id = idRef.current
    if (!bridge || !opts.enabled || !id || !opts.url) return
    if (opts.url === lastNativeUrlRef.current) return
    lastNativeUrlRef.current = opts.url
    void bridge
      .navigate(id, opts.url)
      .then((info) => setState(info))
      .catch(() => {})
  }, [bridge, opts.enabled, opts.url])

  useEffect(() => {
    if (!bridge || !opts.enabled) return
    return bridge.onState((info) => {
      if (info.panelKey !== panelKey && info.id !== idRef.current) return
      idRef.current = info.id
      if (info.url) lastNativeUrlRef.current = info.url
      setState(info)
      if (info.url && /^https?:\/\//i.test(info.url) && info.url !== urlRef.current) {
        onUrlSyncRef.current(info.url)
      }
    })
  }, [bridge, opts.enabled, panelKey])

  const tabId = state?.id ?? null
  const shouldShow = Boolean(bridge && opts.enabled && opts.shown && !opts.paused && !occluded && tabId)
  useEffect(() => {
    if (!bridge || !tabId) return
    const el = opts.stage.current
    if (!shouldShow || !el) {
      void bridge.setVisible(tabId, false).catch(() => {})
      return
    }
    return observeStageBounds(bridge, tabId, el)
  }, [bridge, tabId, shouldShow, opts.stage])

  const actions = useNativeBrowserActions(bridge, idRef, lastNativeUrlRef, state?.owner, setState)
  if (!bridge) return null
  return { state, ...actions }
}
