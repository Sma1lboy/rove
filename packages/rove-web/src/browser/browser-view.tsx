import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import { useEffect, useRef, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { useFrameProbe } from "../lib/use-frame-probe.ts"
import type { AppModel } from "../model.ts"
import { PreviewHost } from "../sessions/preview-host.tsx"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import {
  BROWSER,
  BROWSER_BAR,
  BROWSER_ERROR_CARD,
  BROWSER_FRAME,
  BROWSER_STAGE,
  BROWSER_TOOLS,
  BROWSER_URL,
  SIDE_EMPTY,
} from "../ui/shell/panel.ts"
import { BrowserAnnotate } from "./browser-annotate.tsx"
import { canCapture } from "./browser-capture.ts"
import {
  BlankTab,
  BrowserActivityPill,
  BrowserErrorCard,
  BrowserHandoffBanner,
  BrowserProgressBar,
} from "./browser-chrome.tsx"
import { CookieImportButton } from "./browser-cookies-dialog.tsx"
import { useLoopbackProbe } from "./browser-loopback-probe.ts"
import { PickButton } from "./browser-pick.tsx"
import { useLocalProxyFrame } from "./browser-proxy-frame.ts"
import { type BrowserTab, type FrameMove, browserUrl } from "./browser-tabs.ts"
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
import { useFileReader } from "./file-home.ts"
import { useFramePlace } from "./frame-place.ts"
import { approveProxyPort, canUseLocalProxy } from "./local-proxy-client.ts"
import { usePreview } from "./preview/use-preview.ts"
import { useNativeBrowser } from "./use-native-browser.ts"

export function BrowserView({
  model,
  taskId,
  tab,
  root,
  shown,
  hidden = false,
  restored,
  onClose,
  onNavigate,
  onFollow,
  onStep,
}: {
  model: AppModel
  taskId: string
  tab: BrowserTab
  root: string | undefined
  shown: boolean
  hidden?: boolean
  restored: boolean
  onClose: () => void
  onNavigate: (url: string) => void
  onFollow: (from: string, url: string, how: FrameMove) => void
  onStep: (at: number) => void
}) {
  useLocale()
  const url = browserUrl(tab)
  const path = filePath(url)
  const address = path === null ? url : fileShown(path, root)
  const reader = useFileReader(model, taskId, path)
  const [draft, setDraft] = useState(address)
  const [problem, setProblem] = useState<"invalid" | null>(null)
  const [reloads, setReloads] = useState(0)
  const [, setApprovalTick] = useState(0)
  const [spins, setSpins] = useState(0)
  const [annotating, setAnnotating] = useState(false)
  const [nativeBackdrop, setNativeBackdrop] = useState<string | undefined>(undefined)
  const [iframeLoading, setIframeLoading] = useState(false)
  const [iframePainted, setIframePainted] = useState(false)
  const [iframeFailed, setIframeFailed] = useState(false)
  const [dismissedHandoffAt, setDismissedHandoffAt] = useState<number | null>(null)
  const lastFrameSrcRef = useRef("")
  const stage = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const bar = useRef<HTMLInputElement>(null)
  const hello = useStore(model.client.conn).hello
  const peerLocal = hello?.peer?.local
  const bridgeSupportsProxy = hello?.localProxy === true
  const proxySupported = bridgeSupportsProxy && canUseLocalProxy()
  const isNative = hasDesktopBrowser()
  const narrow = useNarrow()
  const barless = narrow && path !== null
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

  const parsedUrl = verdict && url ? new URL(url) : null
  const host = parsedUrl?.hostname ?? ""
  const hostWithPort = parsedUrl?.host ?? ""
  const isLoopbackWeb = !isNative && verdict === "yes" && isLoopbackHost(host)
  const needsProbe = !isNative && verdict === "yes" && url.startsWith("https:") && !isLoopbackHost(host)
  const { pending, probe } = useFrameProbe(model.client, url, needsProbe)
  const loopbackStatus = useLoopbackProbe(model.client, url, isLoopbackWeb, reloads)
  const proxy = useLocalProxyFrame(model.client, url, verdict === "proxy" && path === null, reloads, hello?.host)
  const { preview, trouble } = usePreview(model.client, proxy, reloads)
  const note = url && verdict ? frameNote(url, verdict, probe) : null
  const loopbackUnreachable = isLoopbackWeb && loopbackStatus === "unreachable"
  const loopbackRefused = isLoopbackWeb && loopbackStatus === "refuses"
  const loopbackBlocked = loopbackUnreachable || loopbackRefused
  const readyFramed =
    (verdict === "yes" && !note && !pending && !loopbackBlocked && !iframeFailed) ||
    (verdict === "proxy" && proxy.status === "ready" && !trouble)
  const activeFrameSrc = verdict === "proxy" && proxy.status === "ready" ? proxy.src : verdict === "yes" ? url : ""
  if (readyFramed && activeFrameSrc) lastFrameSrcRef.current = activeFrameSrc
  const holdingPrevFrame =
    !isNative &&
    !note &&
    !loopbackBlocked &&
    !iframeFailed &&
    Boolean(lastFrameSrcRef.current) &&
    (pending || (verdict === "proxy" && proxy.status === "loading"))
  const framed = readyFramed || holdingPrevFrame
  const { src: frameSrc, n: loads } = useFramePlace({
    taskId,
    tab,
    frame,
    src: !framed ? "" : readyFramed ? activeFrameSrc : lastFrameSrcRef.current,
    proxied: verdict === "proxy",
    preview,
    reloads,
    onMove: onFollow,
  })
  const externalHref =
    verdict === "proxy" ? (proxy.status === "ready" ? proxy.src : null) : verdict === "remote" ? null : url || null
  const native = useNativeBrowser({
    taskId,
    tabId: tab.id,
    url,
    enabled: isNative && path === null && framed,
    shown,
    hidden,
    paused: annotating,
    stage,
    onUrlSync: onNavigate,
  })

  useEffect(() => {
    void reloads
    setIframeFailed(false)
    if (isNative || !framed || !frameSrc) {
      setIframeLoading(false)
      return
    }
    setIframeLoading(true)
  }, [isNative, framed, frameSrc, reloads])

  const isLoading = isNative
    ? Boolean(native?.state?.loading)
    : iframeLoading || pending || loopbackStatus === "checking" || (verdict === "proxy" && proxy.status === "loading")

  const load = (input: string) => {
    const fromHome = /^~(\/.*)/.exec(input.trim())?.[1]
    if (fromHome) {
      void model.client.request<{ dir: string }>("files.browse", { taskId, dir: "~" }).then(
        (home) => load(`${home.dir}${fromHome}`),
        () => setProblem("invalid"),
      )
      return
    }
    const next = normalizePath(input, root) ?? normalizeUrl(input)
    setProblem(next === null && input.trim() !== "" ? "invalid" : null)
    if (next === null) return
    const nextPort = filePath(next) === null ? loopbackPort(next) : null
    if (nextPort !== null) {
      approveProxyPort(nextPort, hello?.host)
      setApprovalTick((n) => n + 1)
    }
    setIframeFailed(false)
    if (next === url) {
      setDraft(address)
      if (native && path === null) native.reload()
      else setReloads((n) => n + 1)
    } else {
      onNavigate(next)
    }
  }

  const retry = () => {
    setIframeFailed(false)
    setSpins((n) => n + 1)
    if (native && path === null) native.reload()
    else setReloads((n) => n + 1)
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
  const message = loopbackUnreachable
    ? t("browser.loopbackRefused", { host: hostWithPort || host })
    : loopbackRefused
      ? t("browser.refuses", { host: hostWithPort || host })
      : iframeFailed
        ? t("browser.unreachable", { host: hostWithPort || host })
        : note?.key === "remote" && bridgeSupportsProxy && !canUseLocalProxy()
          ? t("browser.relayOff", { host: note.host, machine: machineLabel })
          : note
            ? t(`browser.${note.key}`, { host: note.host })
            : verdict === null && path === null
              ? t(`browser.${problem ?? "empty"}`)
              : null
  const retryableError = loopbackBlocked || iframeFailed || note?.key === "unreachable" || note?.key === "refuses"
  const showHandoffBanner =
    Boolean(native?.state && framed && native.state.owner === "human" && native.state.handoffReason) &&
    dismissedHandoffAt !== (native?.state?.handoffAt ?? 0)

  const nav = (
    <>
      <button
        type="button"
        className={iconButton({ small: true })}
        disabled={backDisabled}
        title={t("browser.back")}
        aria-label={t("browser.back")}
        onClick={() => (native && path === null ? native.goBack() : onStep(tab.at - 1))}
      >
        <Icon name="chevron-left" narrow="md" />
      </button>
      <button
        type="button"
        className={iconButton({ small: true })}
        disabled={forwardDisabled}
        title={t("browser.forward")}
        aria-label={t("browser.forward")}
        onClick={() => (native && path === null ? native.goForward() : onStep(tab.at + 1))}
      >
        <Icon name="chevron-right" narrow="md" />
      </button>
      <button
        type="button"
        className={iconButton({ small: true })}
        disabled={!framed && path === null && proxy.status !== "error" && !retryableError}
        title={t("browser.reload")}
        aria-label={t("browser.reload")}
        onClick={retry}
      >
        <Icon
          name="refresh"
          narrow="md"
          key={spins}
          className={spins > 0 ? "motion-safe:animate-spin-once" : undefined}
        />
      </button>
    </>
  )
  const acts = (
    <>
      {native?.activity && framed && <BrowserActivityPill action={native.activity.action} />}
      {native?.state && framed && (
        <Button
          variant="pill"
          aria-current={native.state.owner === "agent" ? "true" : undefined}
          title={native.state.owner === "agent" ? t("browser.takeControl") : t("browser.handToAgent")}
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
          <Icon name="edit" narrow="md" />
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
          shown={shown && !hidden}
        />
      )}
      {isNative && path === null && <CookieImportButton url={url} nativeId={native?.state?.id} />}
      {externalHref && path === null ? (
        <a
          className={iconButton({ small: true })}
          href={externalHref}
          target="_blank"
          rel={preview ? "noopener" : "noopener noreferrer"}
          referrerPolicy={preview ? "origin" : undefined}
          title={t("browser.openTab")}
          aria-label={t("browser.openTab")}
        >
          <Icon name="external" narrow="md" />
        </a>
      ) : (
        <button type="button" className={iconButton({ small: true })} disabled aria-label={t("browser.openTab")}>
          <Icon name="external" narrow="md" />
        </button>
      )}
    </>
  )

  return (
    <div className={BROWSER}>
      <form
        className={barless ? "hidden" : BROWSER_BAR}
        onSubmit={(e) => {
          e.preventDefault()
          bar.current?.blur()
          load(draft)
        }}
      >
        {!narrow && nav}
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
        {!narrow && acts}
      </form>
      {showHandoffBanner && native?.state?.handoffReason && (
        <BrowserHandoffBanner
          reason={native.state.handoffReason}
          onHandBack={() => native.toggleHandoff()}
          onDismiss={() => setDismissedHandoffAt(native.state?.handoffAt ?? 0)}
        />
      )}
      {path !== null ? (
        reader && (
          <PreviewHost
            key={tab.id}
            model={model}
            view={{
              ...reader,
              scope: "working",
              file: true,
              ...(reader.taskId === taskId ? {} : { borrowed: true }),
              ...(tab.jump?.url === url ? { jump: tab.jump } : {}),
            }}
            notesTo={{ taskId, path }}
            reloadAt={`${reloads}:${tab.read ?? ""}`}
            active={shown && !hidden}
            restored={restored}
            onClose={onClose}
          />
        )
      ) : framed ? (
        <div ref={stage} className={BROWSER_STAGE} data-native-browser={native?.state?.id ?? undefined}>
          <BrowserProgressBar loading={isLoading} />
          {!isNative && frameSrc && (
            <iframe
              ref={frame}
              key={`${tab.id}#${reloads}#${loads}`}
              className={`${BROWSER_FRAME} ${iframePainted ? "opacity-100" : "opacity-0"}`}
              src={frameSrc}
              title={url}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              referrerPolicy={preview ? "origin" : verdict === "proxy" ? "same-origin" : "no-referrer"}
              onLoad={() => {
                setIframeLoading(false)
                setIframePainted(true)
              }}
              onError={() => {
                setIframeLoading(false)
                setIframeFailed(true)
              }}
            />
          )}
          {annotating && (
            <BrowserAnnotate
              key={reloads}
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
            tone="primary"
            onClick={() => {
              approveProxyPort(proxy.port, hello?.host)
              setApprovalTick((n) => n + 1)
            }}
          >
            {t("browser.proxyOpen", { host: proxy.host })}
          </Button>
        </div>
      ) : verdict === "proxy" && proxy.status === "loading" ? (
        <div className={BROWSER_STAGE}>
          <BrowserProgressBar loading />
          <p className={SIDE_EMPTY}>{t("browser.proxyConnecting", { host: proxy.host })}</p>
        </div>
      ) : trouble ? (
        <BrowserErrorCard message={trouble} retryable externalHref={externalHref} onRetry={retry} />
      ) : verdict === "proxy" && proxy.status === "error" ? (
        <div className={BROWSER_ERROR_CARD}>
          <p>
            {proxy.code === "PORT_BLOCKED"
              ? t("browser.proxyBlocked", { host: proxy.host })
              : proxy.code === "SW_UNAVAILABLE"
                ? t("browser.proxyNeedsSw", { host: proxy.host })
                : proxy.code === "PREVIEW_ADDRESS"
                  ? t("browser.previewAddress", { host: proxy.host })
                  : t("browser.proxyFailed", { host: proxy.host, error: proxy.error })}
          </p>
          {proxy.code !== "PORT_BLOCKED" && proxy.code !== "SW_UNAVAILABLE" && (
            <Button tone="primary" onClick={() => setReloads((n) => n + 1)}>
              {t("browser.proxyRetry")}
            </Button>
          )}
        </div>
      ) : verdict === null && problem === null ? (
        <BlankTab model={model} taskId={taskId} active={shown && !hidden} hostKey={hello?.host} onOpen={onNavigate} />
      ) : message ? (
        <BrowserErrorCard message={message} retryable={retryableError} externalHref={externalHref} onRetry={retry} />
      ) : null}
      {narrow && !barless && url && (
        <div className={BROWSER_TOOLS} data-browser-tools="">
          {nav}
          {acts}
        </div>
      )}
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
