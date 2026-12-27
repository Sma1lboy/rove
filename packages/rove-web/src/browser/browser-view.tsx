import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import { useEffect, useRef, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { useFrameProbe } from "../lib/use-frame-probe.ts"
import { useMachineRetry } from "../machines/machine-away.ts"
import type { AppModel } from "../model.ts"
import { PreviewHost } from "../sessions/preview-host.tsx"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import {
  BROWSER,
  BROWSER_BAR,
  BROWSER_BAR_FAR,
  BROWSER_FRAME,
  BROWSER_MACHINE,
  BROWSER_STAGE,
  BROWSER_TOOLS,
  BROWSER_URL,
  PANEL_BANNER,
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
  ProxyErrorCard,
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
import { useFileReader, useReloads } from "./file-home.ts"
import { useFramePlace } from "./frame-place.ts"
import { canUseLocalProxy } from "./local-proxy-client.ts"
import { approveProxyPort } from "./preview/approved-ports.ts"
import { OpenTabLink } from "./preview/open-tab-link.tsx"
import type { PortHome } from "./preview/port-home.ts"
import { usePortState } from "./preview/use-port-state.ts"
import { usePreview } from "./preview/use-preview.ts"
import { useNativeBrowser } from "./use-native-browser.ts"

export function BrowserView({
  model,
  taskId,
  tab,
  home,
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
  home?: PortHome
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
  const [reloads, readAgain] = useReloads(path)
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
  const portsOpen = canUseLocalProxy(undefined, hello?.relayPreviews)
  const proxySupported = bridgeSupportsProxy && portsOpen
  const farPort = home && path === null ? loopbackPort(url) : null
  const far = farPort !== null
  const isNative = hasDesktopBrowser() && !far
  const narrow = useNarrow()
  const barless = narrow && path !== null
  const verdict =
    !url || path !== null
      ? null
      : far
        ? canProxyFar(url, proxySupported && hello?.farPorts === true)
        : canFrame(url, window.location, peerLocal, isNative, proxySupported)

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
  const plainDraft = far && !editing ? draft.replace(/^http:\/\//, "") : draft
  const shownDraft = path === null || editing || !bar.current ? plainDraft : elideToBar(bar.current, draft, barWidth)

  const parsedUrl = verdict && url ? new URL(url) : null
  const host = parsedUrl?.hostname ?? ""
  const hostWithPort = parsedUrl?.host ?? ""
  const isLoopbackWeb = !isNative && verdict === "yes" && isLoopbackHost(host)
  const needsProbe = !isNative && verdict === "yes" && url.startsWith("https:") && !isLoopbackHost(host)
  const { pending, probe } = useFrameProbe(model.client, url, needsProbe)
  const loopbackStatus = useLoopbackProbe(model.client, url, isLoopbackWeb, reloads)
  const proxy = useLocalProxyFrame(model.client, url, verdict === "proxy" && path === null, reloads, hello?.host, home)
  const { preview, sealed, roveAt, alone, trouble } = usePreview(model.client, proxy, reloads, home)
  const farDown = usePortState(model.client, home, farPort, proxy.status === "ready")
  const note = url && verdict ? frameNote(url, verdict, probe) : null
  const loopbackUnreachable = isLoopbackWeb && loopbackStatus === "unreachable"
  const loopbackRefused = isLoopbackWeb && loopbackStatus === "refuses"
  const loopbackBlocked = loopbackUnreachable || loopbackRefused
  const readyFramed =
    (verdict === "yes" && !note && !pending && !loopbackBlocked && !iframeFailed) ||
    (verdict === "proxy" && proxy.status === "ready" && !trouble && !farDown?.covers)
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
    verdict === "proxy"
      ? proxy.status === "ready" && alone
        ? proxy.src
        : null
      : verdict === "remote"
        ? null
        : url || null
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

  const reload = () => (native && path === null ? native.reload() : readAgain())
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
      approveProxyPort(nextPort, hello?.host, home?.machine)
      setApprovalTick((n) => n + 1)
    }
    setIframeFailed(false)
    if (next === url) {
      setDraft(address)
      reload()
    } else {
      onNavigate(next)
    }
  }

  useMachineRetry(proxy.status === "error" && proxy.code === "MACHINE_UNREACHABLE" && proxy, readAgain)

  const retry = () => {
    setIframeFailed(false)
    setSpins((n) => n + 1)
    reload()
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
  const hubLabel = hello?.name || hello?.host || "Rove"
  const machineLabel = far && home ? home.label : hubLabel
  const farSaid = farDown ? t(FAR_SAID[farDown.state], { host: hostWithPort, machine: machineLabel }) : null
  const message = loopbackUnreachable
    ? t("browser.loopbackRefused", { host: hostWithPort || host })
    : loopbackRefused
      ? t("browser.refuses", { host: hostWithPort || host })
      : iframeFailed
        ? t("browser.unreachable", { host: hostWithPort || host })
        : note?.key === "remote" && far
          ? t(hello?.farPorts ? "browser.farHttp" : "browser.farOld", {
              host: note.host,
              machine: machineLabel,
              hub: hubLabel,
            })
          : note?.key === "remote" && bridgeSupportsProxy && !portsOpen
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
      <OpenTabLink href={path === null ? externalHref : null} own={Boolean(preview?.own)} />
    </>
  )

  return (
    <div className={BROWSER}>
      <form
        className={barless ? "hidden" : far ? BROWSER_BAR_FAR : BROWSER_BAR}
        onSubmit={(e) => {
          e.preventDefault()
          bar.current?.blur()
          load(draft)
        }}
      >
        {!narrow && nav}
        {far && (
          <span
            className={BROWSER_MACHINE}
            title={t("browser.onMachine", { machine: machineLabel })}
            data-browser-machine=""
          >
            <Icon name="device-desktop" size="xs" />
            <span className="truncate">{machineLabel}</span>
          </span>
        )}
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
      {sealed && framed && path === null && (
        <output className={PANEL_BANNER} data-browser-sealed="">
          <span className="min-w-0 flex-1">
            {t("browser.previewSealed")}
            {roveAt &&
              ` ${t("browser.previewSealedHere", { machine: hubLabel, address: `http://localhost:${roveAt}` })}`}
          </span>
        </output>
      )}
      {farSaid && framed && (
        <output className={PANEL_BANNER} data-browser-far={farDown?.state}>
          <span className="min-w-0 flex-1">{farSaid}</span>
        </output>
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
              referrerPolicy={preview?.own ? "origin" : verdict === "proxy" ? "same-origin" : "no-referrer"}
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
              approveProxyPort(proxy.port, hello?.host, home?.machine)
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
      ) : farSaid ? (
        <BrowserErrorCard message={farSaid} retryable externalHref={null} onRetry={retry} />
      ) : trouble ? (
        <BrowserErrorCard message={trouble} retryable externalHref={externalHref} onRetry={retry} />
      ) : verdict === "proxy" && proxy.status === "error" ? (
        <ProxyErrorCard proxy={proxy} machine={machineLabel} onRetry={readAgain} />
      ) : verdict === null && problem === null ? (
        <BlankTab
          model={model}
          taskId={taskId}
          active={shown && !hidden}
          hostKey={hello?.host}
          home={home}
          onOpen={onNavigate}
        />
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

const FAR_SAID = { away: "browser.farAway", closed: "browser.farClosed", denied: "browser.farDenied" } as const

const canProxyFar = (url: string, supported: boolean) =>
  supported && url.startsWith("http:") ? ("proxy" as const) : ("remote" as const)

const measure = document.createElement("canvas").getContext("2d")

function elideToBar(el: HTMLInputElement, text: string, width: number): string {
  const style = getComputedStyle(el)
  const room = width - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
  if (!measure || !(room > 0)) return text
  measure.font = style.font
  return elidePath(text, (s) => measure.measureText(s).width <= room)
}
