import { hostOf, siteOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { GlassButton } from "@sma1lboy/rove-ui/phone.tsx"
import { iconButton } from "@sma1lboy/rove-ui/recipes.ts"
import { useEffect, useRef, useState } from "react"
import { PageMarkup } from "../artifacts/page-view.tsx"
import { chatsAsBot } from "../bots/bots.ts"
import { useLeftInCode } from "../files/left-in-code.ts"
import { t, useLocale } from "../i18n/index.ts"
import { rowOf } from "../lib/every-row.ts"
import { useFrameProbe } from "../lib/use-frame-probe.ts"
import { useMachineRetry } from "../machines/machine-away.ts"
import type { AppModel } from "../model.ts"
import { narrowToMain } from "../panels/panel-layout.ts"
import { openFile } from "../panels/panel-state.ts"
import { PreviewHost } from "../sessions/preview-host.tsx"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import {
  BROWSER,
  BROWSER_FRAME,
  BROWSER_STAGE,
  BROWSER_TOOLS,
  BROWSER_TOOLS_MID,
  BROWSER_TOOLS_WIDE,
  PANEL_BANNER,
  SIDE_EMPTY,
} from "../ui/shell/panel.ts"
import { AddressBar } from "./address/address-bar.tsx"
import { BrowserAnnotate } from "./browser-annotate.tsx"
import { canCapture } from "./browser-capture.ts"
import {
  BlankTab,
  BrowserErrorCard,
  BrowserMoreTools,
  BrowserOwnerSwitch,
  BrowserProgressBar,
  ProxyErrorCard,
} from "./browser-chrome.tsx"
import { CookieImportButton } from "./browser-cookies-dialog.tsx"
import { useLoopbackProbe } from "./browser-loopback-probe.ts"
import { PickButton } from "./browser-pick.tsx"
import { useLocalProxyFrame } from "./browser-proxy-frame.ts"
import { type BrowserTab, type FrameMove, browserTabLabel, browserUrl } from "./browser-tabs.ts"
import {
  canFrame,
  filePath,
  fileShown,
  frameNote,
  isLoopbackHost,
  isWebPage,
  normalizePath,
  normalizeUrl,
} from "./browser-url.ts"
import { hasDesktopBrowser } from "./desktop-browser.ts"
import { useFileReader, useReloads } from "./file-home.ts"
import { useFramePlace } from "./frame-place.ts"
import { canUseLocalProxy, inIosApp } from "./local-proxy-client.ts"
import { OpenTabLink } from "./preview/open-tab-link.tsx"
import type { PortHome } from "./preview/port-home.ts"
import { useLeaving } from "./preview/use-leaving.tsx"
import { usePortState } from "./preview/use-port-state.ts"
import { usePreview } from "./preview/use-preview.ts"
import { useNativeBrowser } from "./use-native-browser.ts"

let openedDirect: ReadonlySet<string> = new Set()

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
  useLeftInCode(taskId, tab, reader)
  const [settled, setSettled] = useState(0)
  const [problem, setProblem] = useState<"invalid" | null>(null)
  const [reloads, readAgain] = useReloads(path)
  const [spins, setSpins] = useState(0)
  const [annotating, setAnnotating] = useState(false)
  const [iframeLoading, setIframeLoading] = useState(false)
  const [iframePainted, setIframePainted] = useState(false)
  const [iframeFailed, setIframeFailed] = useState(false)
  const lastFrameSrcRef = useRef("")
  const stage = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const hello = useStore(model.client.conn).hello
  const peerLocal = hello?.peer?.local
  const bridgeSupportsProxy = hello?.localProxy === true
  const portsOpen = canUseLocalProxy(undefined, hello?.relayPreviews)
  const proxySupported = bridgeSupportsProxy && portsOpen
  const lan = proxySupported && hello?.lan === true && !inIosApp()
  const own = home ? undefined : hello?.host
  const site = path === null ? siteOf(url, own) : null
  const plain = site?.host === "localhost" && !site.tls
  const far = Boolean(home && site && (site.host === "localhost" || lan))
  const isNative = hasDesktopBrowser() && !far
  const narrow = useNarrow()
  const page = path !== null && isWebPage(path)
  const barless = narrow && path !== null
  const [direct, setDirect] = useState(openedDirect)
  const verdict =
    !url || path !== null
      ? null
      : far
        ? proxySupported && hello?.farPorts && (plain || lan)
          ? "proxy"
          : "remote"
        : canFrame(url, window.location, peerLocal, isNative, {
            ports: proxySupported,
            lan,
            own,
            direct: site !== null && direct.has(hostOf(site)),
          })
  const openDirect =
    plain && !far && (peerLocal ?? isLoopbackHost(window.location.hostname))
      ? () => {
          openedDirect = new Set([...openedDirect, hostOf(site)])
          setDirect(openedDirect)
        }
      : undefined

  // biome-ignore lint/correctness/useExhaustiveDependencies: another address is the cue
  useEffect(() => setProblem(null), [address])

  const parsedUrl = verdict && url ? new URL(url) : null
  const host = parsedUrl?.hostname ?? ""
  const hostWithPort = parsedUrl?.host ?? ""
  const isLoopbackWeb = !isNative && verdict === "yes" && isLoopbackHost(host)
  const needsProbe = !isNative && verdict === "yes" && url.startsWith("https:") && !isLoopbackHost(host)
  const { pending, probe } = useFrameProbe(model.client, url, needsProbe)
  const loopbackStatus = useLoopbackProbe(model.client, url, isLoopbackWeb, reloads)
  const proxy = useLocalProxyFrame(model.client, url, verdict === "proxy" ? site : null, reloads, home)
  const { preview, sealed, roveAt, alone, trouble } = usePreview(model.client, proxy, reloads, home, openDirect)
  const farDown = usePortState(model.client, home, far ? site : null, proxy.status === "ready")
  const note = url && verdict ? frameNote(url, verdict, probe) : null
  const loopbackUnreachable = isLoopbackWeb && loopbackStatus === "unreachable"
  const loopbackRefused = isLoopbackWeb && loopbackStatus === "refuses"
  const loopbackBlocked = loopbackUnreachable || loopbackRefused
  const opens = (to: string) => {
    if (to.startsWith("https:")) return true
    const next = siteOf(to, own)
    return next !== null && (lan || (next.host === "localhost" && !next.tls))
  }
  const machineLabel = far && home ? home.label : hello?.name || hello?.host || "Rove"
  const leaving = useLeaving({ taskId, url, reloads, machine: machineLabel, opens, onFollow, reload: readAgain })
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
    onLeave: leaving.onLeave,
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
    const next = normalizePath(input, root) ?? normalizeUrl(input, own)
    setProblem(next === null && input.trim() !== "" ? "invalid" : null)
    if (next === null) return
    setIframeFailed(false)
    if (next === url) {
      setSettled((n) => n + 1)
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

  const backDisabled = native && path === null ? !native.state?.canGoBack : tab.at <= 0
  const forwardDisabled = native && path === null ? !native.state?.canGoForward : tab.at >= tab.urls.length - 1
  const hubLabel = hello?.name || hello?.host || "Rove"
  const farSaid = farDown ? t(FAR_SAID[farDown.state], { host: hostWithPort, machine: machineLabel }) : null
  const message = loopbackUnreachable
    ? t("browser.loopbackRefused", { host: hostWithPort || host })
    : loopbackRefused
      ? t("browser.refuses", { host: hostWithPort || host })
      : iframeFailed
        ? t("browser.unreachable", { host: hostWithPort || host })
        : note?.key === "remote" && far
          ? t("browser.farOld", {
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
      <div className={BROWSER_TOOLS_MID} data-browser-tool="">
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
      </div>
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
  const markable = framed || page
  const markOn = annotating && markable
  const acts = (
    <>
      {native?.state && framed && <BrowserOwnerSwitch owner={native.state.owner} onPick={native.setOwner} />}
      <div className={page ? "contents" : BROWSER_TOOLS_MID} data-browser-tool="">
        {(page || canCapture() || isNative || (verdict === "proxy" && !inIosApp())) && (
          <Button
            variant={markOn ? "iconOn" : "icon"}
            disabled={!markable}
            title={t("browser.annotate")}
            aria-label={t("browser.annotate")}
            aria-pressed={markOn}
            onClick={() => setAnnotating(!annotating)}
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
      </div>
      <div className={BROWSER_TOOLS_WIDE} data-browser-tool="">
        {isNative && path === null && <CookieImportButton url={url} nativeId={native?.state?.id} />}
        {!page && <OpenTabLink href={path === null ? externalHref : null} own={Boolean(preview?.own)} />}
      </div>
      <BrowserMoreTools
        on={markOn}
        also={
          page ? [{ label: t("artifact.source"), run: () => openFile(taskId, path, undefined, "code") }] : undefined
        }
      />
    </>
  )

  const markup = annotating && (
    <BrowserAnnotate
      key={page || native ? reloads : `${reloads}#${loads}#${frameSrc}`}
      model={model}
      taskId={taskId}
      url={url}
      stage={stage}
      frame={frame}
      nativeId={native?.state?.id}
      onClose={() => setAnnotating(false)}
      onSent={
        barless
          ? () => {
              setAnnotating(false)
              narrowToMain(taskId, chatsAsBot(rowOf(model, taskId)))
            }
          : undefined
      }
    />
  )

  return (
    <div className={`${BROWSER} relative`}>
      <AddressBar
        address={address}
        path={path}
        root={root}
        invalid={problem !== null}
        settled={settled}
        machine={far ? machineLabel : undefined}
        before={narrow ? null : nav}
        after={narrow ? null : acts}
        hidden={barless}
        label={narrow && shown && !hidden && path === null ? browserTabLabel(url) : undefined}
        onGo={load}
        onLeave={() => setProblem(null)}
      />
      {sealed && framed && !leaving.card && path === null && (
        <output className={PANEL_BANNER} data-browser-sealed="">
          <span className="min-w-0 flex-1">
            {t("browser.previewSealed")}
            {roveAt &&
              ` ${t("browser.previewSealedHere", { machine: hubLabel, address: `http://localhost:${roveAt}` })}`}
          </span>
        </output>
      )}
      {framed && leaving.banner}
      {farSaid && framed && (
        <output className={PANEL_BANNER} data-browser-far={farDown?.state}>
          <span className="min-w-0 flex-1">{farSaid}</span>
        </output>
      )}
      {path !== null ? (
        reader && (
          <PageMarkup.Provider value={page ? { stage, frame, over: markup } : null}>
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
          </PageMarkup.Provider>
        )
      ) : framed && leaving.card ? (
        leaving.card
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
          {!native && markup}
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
        <ProxyErrorCard proxy={proxy} url={url} machine={machineLabel} onRetry={readAgain} />
      ) : verdict === null && problem === null ? (
        <BlankTab model={model} taskId={taskId} active={shown && !hidden} onOpen={onNavigate} />
      ) : message ? (
        <BrowserErrorCard message={message} retryable={retryableError} externalHref={externalHref} onRetry={retry} />
      ) : null}
      {native && framed && path === null && markup}
      {barless && page && !annotating && (
        <div className="absolute right-4 bottom-4">
          <GlassButton kind="mark-up" label={t("browser.annotate")} onClick={() => setAnnotating(true)}>
            <Icon name="edit" size="lg" />
          </GlassButton>
        </div>
      )}
      {narrow && !barless && url && (
        <div className={BROWSER_TOOLS} data-browser-tools="">
          {nav}
          {acts}
        </div>
      )}
    </div>
  )
}

const FAR_SAID = {
  away: "browser.farAway",
  closed: "browser.farClosed",
  denied: "browser.farDenied",
  barred: "browser.farBarred",
  old: "browser.farTooOld",
} as const
