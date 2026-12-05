import { IconChevronLeft, IconChevronRight, IconExternalLink, IconPencil, IconRefresh } from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "./bridge.ts"
import { BrowserAnnotate } from "./browser-annotate.tsx"
import { canCapture } from "./browser-capture.ts"
import { PickButton } from "./browser-pick.tsx"
import { type BrowserTab, browserUrl } from "./browser-tabs.ts"
import {
  canFrame,
  elidePath,
  filePath,
  fileShown,
  frameNote,
  isLoopbackHost,
  loopbackPort,
  normalizePath,
  normalizeUrl,
} from "./browser-url.ts"
import { hasDesktopBrowser } from "./desktop-browser.ts"
import { t, useLocale } from "./i18n/index.ts"
import {
  approveProxyPort,
  buildProxyFrameUrl,
  cachedProxyGrant,
  canUseLocalProxy,
  isProxyPortApproved,
  isProxyWorkerReady,
  proxyGrantEpoch,
  requestProxyGrant,
  watchProxyReconnect,
} from "./local-proxy-client.ts"
import type { AppModel } from "./model.ts"
import { usePagePorts } from "./ports-strip.tsx"
import { PreviewHost } from "./preview-host.tsx"
import { relayed } from "./relay-transport.ts"
import { useStore } from "./store.ts"
import { Button } from "./ui/button.tsx"
import {
  BROWSER,
  BROWSER_BAR,
  BROWSER_FRAME,
  BROWSER_STAGE,
  BROWSER_URL,
  SIDE_EMPTY,
  SIDE_EMPTY_LIST,
  iconButton,
} from "./ui/panel.ts"
import { ROW_TITLE, rowClass } from "./ui/row.ts"
import { useFrameProbe } from "./use-frame-probe.ts"
import { useNativeBrowser } from "./use-native-browser.ts"

type ProxyFrameState =
  | { readonly status: "idle" }
  | { readonly status: "confirm"; readonly port: number; readonly host: string }
  | { readonly status: "loading"; readonly port: number; readonly host: string }
  | { readonly status: "ready"; readonly port: number; readonly host: string; readonly src: string }
  | {
      readonly status: "error"
      readonly port: number
      readonly host: string
      readonly code: string
      readonly error: string
    }

function resolveCachedProxyState(
  url: string,
  enabled: boolean,
  port: number | null,
  host: string,
  approved: boolean,
  reloads: number,
): ProxyFrameState {
  if (!enabled || port === null) return { status: "idle" }
  if (!approved) return { status: "confirm", port, host }
  if (reloads === 0 && isProxyWorkerReady()) {
    const cached = cachedProxyGrant(port)
    if (cached) return { status: "ready", port, host, src: buildProxyFrameUrl(cached, url) }
  }
  return { status: "loading", port, host }
}

function useLocalProxyFrame(
  client: BridgeClient,
  url: string,
  enabled: boolean,
  reloads: number,
  hostKey: string | undefined,
): ProxyFrameState {
  useStore(proxyGrantEpoch)
  const port = enabled ? loopbackPort(url) : null
  const host = enabled ? new URL(url).host : ""
  const approved = port !== null && isProxyPortApproved(port, hostKey)
  const cached =
    enabled && port !== null && approved && reloads === 0 && isProxyWorkerReady() ? cachedProxyGrant(port) : undefined
  const [state, setState] = useState<ProxyFrameState>(() =>
    resolveCachedProxyState(url, enabled, port, host, approved, reloads),
  )

  useEffect(() => {
    watchProxyReconnect(client)
  }, [client])

  useEffect(() => {
    if (!enabled || port === null) {
      setState({ status: "idle" })
      return
    }
    if (!approved) {
      setState({ status: "confirm", port, host })
      return
    }
    if (cached) {
      setState({ status: "ready", port, host, src: buildProxyFrameUrl(cached, url) })
      return
    }
    let live = true
    setState({ status: "loading", port, host })
    requestProxyGrant(client, port, relayed, { refresh: reloads > 0 }).then(
      (grant) => {
        if (!live) return
        setState({ status: "ready", port, host, src: buildProxyFrameUrl(grant, url) })
      },
      (err: unknown) => {
        if (!live) return
        const code =
          err instanceof BridgeRequestError
            ? err.code
            : err instanceof Error && err.message === "SW_UNAVAILABLE"
              ? "SW_UNAVAILABLE"
              : "PROXY_ERROR"
        const error = err instanceof Error ? err.message : String(err)
        setState({ status: "error", port, host, code, error })
      },
    )
    return () => {
      live = false
    }
  }, [client, url, enabled, port, host, approved, reloads, cached])

  return state
}

function BlankTab(props: { model: AppModel; taskId: string; hostKey?: string; onOpen: (url: string) => void }) {
  const ports = usePagePorts(props.model, props.taskId)
  return (
    <div className={SIDE_EMPTY}>
      {ports.length > 0 && (
        <div className={SIDE_EMPTY_LIST}>
          {ports.map((p) => (
            <button // ui-ok: a list row in the row recipe (`rowClass`), as in the Files tree
              type="button"
              key={p.port}
              className={rowClass({ size: "file" })}
              title={p.url}
              onClick={() => {
                approveProxyPort(p.port, props.hostKey)
                props.onOpen(p.url)
              }}
            >
              <span className={ROW_TITLE}>{p.command}</span>
              <span className="flex-none text-subtle">{`:${p.port}`}</span>
            </button>
          ))}
        </div>
      )}
      <p>{t(ports.length > 0 ? "browser.empty" : "browser.emptyPorts")}</p>
    </div>
  )
}

export function BrowserView({
  model,
  taskId,
  tab,
  root,
  shown,
  restored,
  onClose,
  onNavigate,
  onStep,
}: {
  model: AppModel
  taskId: string
  tab: BrowserTab
  root: string | undefined
  shown: boolean
  restored: boolean
  onClose: () => void
  onNavigate: (url: string) => void
  onStep: (at: number) => void
}) {
  useLocale()
  const url = browserUrl(tab)
  const path = filePath(url)
  const address = path === null ? url : fileShown(path, root)
  const [draft, setDraft] = useState(address)
  const [problem, setProblem] = useState<"invalid" | "outside" | null>(null)
  const [reloads, setReloads] = useState(0)
  const [, setApprovalTick] = useState(0)
  const [spins, setSpins] = useState(0)
  const [annotating, setAnnotating] = useState(false)
  const [nativeBackdrop, setNativeBackdrop] = useState<string | undefined>(undefined)
  const stage = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const bar = useRef<HTMLInputElement>(null)
  const hello = useStore(model.client.conn).hello
  const peerLocal = hello?.peer?.local
  const bridgeSupportsProxy = hello?.localProxy === true
  const proxySupported = bridgeSupportsProxy && canUseLocalProxy()
  const isNative = hasDesktopBrowser()
  const verdict = url && path === null ? canFrame(url, window.location, peerLocal, isNative, proxySupported) : null

  useEffect(() => {
    setDraft(address)
    setProblem(null)
  }, [address])

  const [editing, setEditing] = useState(false)
  const [barWidth, setBarWidth] = useState(0)
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const watch = new ResizeObserver(() => setBarWidth(el.clientWidth))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const shownDraft = path === null || editing || !bar.current ? draft : elideToBar(bar.current, draft, barWidth)

  const host = verdict ? new URL(url).hostname : ""
  const needsProbe = !isNative && verdict === "yes" && url.startsWith("https:") && !isLoopbackHost(host)
  const { pending, probe } = useFrameProbe(model.client, url, needsProbe)
  const proxy = useLocalProxyFrame(model.client, url, verdict === "proxy" && path === null, reloads, hello?.host)
  const note = url && verdict ? frameNote(url, verdict, probe) : null
  const framed = (verdict === "yes" && !note && !pending) || (verdict === "proxy" && proxy.status === "ready")
  const frameSrc = verdict === "proxy" && proxy.status === "ready" ? proxy.src : url
  const externalHref = verdict === "proxy" ? (proxy.status === "ready" ? proxy.src : null) : url || null
  const native = useNativeBrowser({
    taskId,
    tabId: tab.id,
    url,
    enabled: isNative && path === null && framed,
    shown,
    paused: annotating,
    stage,
    onUrlSync: onNavigate,
  })

  const load = (input: string) => {
    const file = normalizePath(input, root)
    const next = file === "outside" ? null : (file ?? normalizeUrl(input))
    setProblem(file === "outside" ? "outside" : next === null && input.trim() !== "" ? "invalid" : null)
    if (next === null) return
    const nextPort = filePath(next) === null ? loopbackPort(next) : null
    if (nextPort !== null) {
      approveProxyPort(nextPort, hello?.host)
      setApprovalTick((n) => n + 1)
    }
    if (next === url) {
      setDraft(address)
      if (native && path === null) native.reload()
      else setReloads(reloads + 1)
    } else {
      onNavigate(next)
      if (native && filePath(next) === null) native.navigate(next)
    }
  }

  const toggleAnnotate = () => {
    if (annotating) {
      setAnnotating(false)
      setNativeBackdrop(undefined)
      return
    }
    if (native) {
      void native.captureDataUrl().then(
        (dataUrl) => {
          setNativeBackdrop(dataUrl)
          setAnnotating(true)
        },
        () => {
          setNativeBackdrop(undefined)
          setAnnotating(false)
        },
      )
      return
    }
    setAnnotating(true)
  }

  const backDisabled = native && path === null ? !native.state?.canGoBack : tab.at <= 0
  const forwardDisabled = native && path === null ? !native.state?.canGoForward : tab.at >= tab.urls.length - 1
  const machineLabel = hello?.name || hello?.host || "Rove"
  const message =
    note?.key === "remote" && bridgeSupportsProxy && !canUseLocalProxy()
      ? t("browser.proxyNeedsSw", { host: note.host })
      : note
        ? t(`browser.${note.key}`, { host: note.host })
        : verdict === null && path === null
          ? t(`browser.${problem ?? "empty"}`)
          : null

  return (
    <div className={BROWSER}>
      <form
        className={BROWSER_BAR}
        onSubmit={(e) => {
          e.preventDefault()
          load(draft)
        }}
      >
        <button
          type="button"
          className={iconButton({ small: true })}
          disabled={backDisabled}
          title={t("browser.back")}
          aria-label={t("browser.back")}
          onClick={() => (native && path === null ? native.goBack() : onStep(tab.at - 1))}
        >
          <IconChevronLeft aria-hidden="true" />
        </button>
        <button
          type="button"
          className={iconButton({ small: true })}
          disabled={forwardDisabled}
          title={t("browser.forward")}
          aria-label={t("browser.forward")}
          onClick={() => (native && path === null ? native.goForward() : onStep(tab.at + 1))}
        >
          <IconChevronRight aria-hidden="true" />
        </button>
        <button
          type="button"
          className={iconButton({ small: true })}
          disabled={!framed && path === null && proxy.status !== "error"}
          title={t("browser.reload")}
          aria-label={t("browser.reload")}
          onClick={() => {
            setSpins(spins + 1)
            if (native && path === null) native.reload()
            else setReloads(reloads + 1)
          }}
        >
          <IconRefresh
            key={spins}
            className={spins > 0 ? "motion-safe:animate-spin-once" : undefined}
            aria-hidden="true"
          />
        </button>
        <input
          ref={bar}
          className={`browser-url mono ${BROWSER_URL}`}
          value={shownDraft}
          placeholder={t("browser.placeholder")}
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
          aria-label={t("browser.address")}
          aria-invalid={problem !== null}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          inputMode="url"
          onChange={(e) => setDraft(e.target.value)}
        />
        {native?.state && framed && (
          <Button
            variant="pill"
            aria-current={native.state.owner === "agent" ? "true" : undefined}
            title={
              native.state.handoffReason ??
              (native.state.owner === "agent" ? t("browser.takeControl") : t("browser.handToAgent"))
            }
            onClick={() => native.toggleHandoff()}
          >
            {native.state.owner === "agent" ? t("browser.takeControl") : t("browser.handToAgent")}
          </Button>
        )}
        {(canCapture() || isNative) && (
          <Button
            variant={annotating && framed ? "iconOn" : "icon"}
            disabled={!framed}
            title={t("browser.annotate")}
            aria-label={t("browser.annotate")}
            aria-pressed={annotating && framed}
            onClick={toggleAnnotate}
          >
            <IconPencil aria-hidden="true" />
          </Button>
        )}
        {path === null && (
          <PickButton
            model={model}
            taskId={taskId}
            url={url}
            nativeId={native?.state?.id}
            frame={frame}
            framed={framed}
          />
        )}
        {externalHref && path === null ? (
          <a
            className={iconButton({ small: true })}
            href={externalHref}
            target="_blank"
            rel="noopener noreferrer"
            title={t("browser.openTab")}
            aria-label={t("browser.openTab")}
          >
            <IconExternalLink aria-hidden="true" />
          </a>
        ) : (
          <button type="button" className={iconButton({ small: true })} disabled aria-label={t("browser.openTab")}>
            <IconExternalLink aria-hidden="true" />
          </button>
        )}
      </form>
      {path !== null ? (
        <PreviewHost
          key={`${path}#${reloads}#${tab.read ?? ""}`}
          model={model}
          view={{ taskId, path, scope: "working", file: true }}
          active={shown}
          restored={restored}
          onClose={onClose}
        />
      ) : framed ? (
        <div ref={stage} className={BROWSER_STAGE} data-native-browser={native?.state?.id ?? undefined}>
          {!isNative && (
            <iframe
              ref={frame}
              key={`${frameSrc}#${reloads}`}
              className={BROWSER_FRAME}
              src={frameSrc}
              title={url}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              referrerPolicy={verdict === "proxy" ? "same-origin" : "no-referrer"}
            />
          )}
          {annotating && (
            <BrowserAnnotate
              key={`${url}#${reloads}`}
              model={model}
              taskId={taskId}
              url={url}
              target={stage}
              backdrop={nativeBackdrop}
              onClose={() => {
                setAnnotating(false)
                setNativeBackdrop(undefined)
              }}
            />
          )}
        </div>
      ) : verdict === "proxy" && proxy.status === "confirm" ? (
        <div className={SIDE_EMPTY}>
          <p>{t("browser.proxyConfirm", { host: proxy.host, machine: machineLabel })}</p>
          <Button
            variant="filled"
            onClick={() => {
              approveProxyPort(proxy.port, hello?.host)
              setApprovalTick((n) => n + 1)
            }}
          >
            {t("browser.proxyOpen", { host: proxy.host })}
          </Button>
        </div>
      ) : verdict === "proxy" && proxy.status === "loading" ? (
        <p className={SIDE_EMPTY}>{t("browser.proxyConnecting", { host: proxy.host })}</p>
      ) : verdict === "proxy" && proxy.status === "error" ? (
        <div className={SIDE_EMPTY}>
          <p>
            {proxy.code === "PORT_BLOCKED"
              ? t("browser.proxyBlocked", { host: proxy.host })
              : proxy.code === "SW_UNAVAILABLE"
                ? t("browser.proxyNeedsSw", { host: proxy.host })
                : t("browser.proxyFailed", { host: proxy.host, error: proxy.error })}
          </p>
          {proxy.code !== "PORT_BLOCKED" && proxy.code !== "SW_UNAVAILABLE" && (
            <Button variant="action" onClick={() => setReloads((n) => n + 1)}>
              {t("browser.proxyRetry")}
            </Button>
          )}
        </div>
      ) : verdict === null && problem === null ? (
        <BlankTab model={model} taskId={taskId} hostKey={hello?.host} onOpen={onNavigate} />
      ) : message ? (
        <p className={SIDE_EMPTY}>{message}</p>
      ) : null}
    </div>
  )
}

const measure = document.createElement("canvas").getContext("2d")

function elideToBar(el: HTMLInputElement, text: string, width: number): string {
  const style = getComputedStyle(el)
  const room = width - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
  if (!measure || !(room > 0)) return text
  measure.font = style.font
  return elidePath(text, (s) => measure.measureText(s).width <= room)
}
