import { noteFailedPreloads, requireChunk } from "./lib/chunk-load.ts"
import { rememberOpenAuth, rememberedOpenAuth, storedToken } from "./relay/auth.ts"
import "@fontsource/jetbrains-mono/400.css"
import "@fontsource/jetbrains-mono/500.css"
import "@fontsource/jetbrains-mono/600.css"
import "@fontsource/jetbrains-mono/700.css"
import { type ReactNode, StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app.tsx"
import { BridgeClient, bridgeUrl } from "./bridge.ts"
import { browserDeps, reloadOnStaleChunk, watchBridgeVersion } from "./desktop/version-reload.ts"
import { ensureLocale, locale, t } from "./i18n/index.ts"
import { watchOwner } from "./inbox/viewing.ts"
import { holdDialogFocus, trapDialogFocus } from "./lib/focus-trap.ts"
import { longPressOpensMenus } from "./lib/long-press.ts"
import { installPerfGlobal } from "./lib/perf-marks.ts"
import { revealScrollbarsOnScroll } from "./lib/scroll-reveal.ts"
import { installTooltips } from "./lib/tooltip.ts"
import { followVisualViewport } from "./lib/viewport.ts"
import { computerOfLink } from "./machines/linked-computer.ts"
import { AppModel } from "./model.ts"
import { resumeStarts } from "./new-session/start/start-session.ts"
import { watchPanel } from "./panels/panel-report.ts"
import { followDirect } from "./relay/direct/follow.ts"
import { openWithoutToken, passwordLoginOn } from "./relay/login.ts"
import { GUEST_TOKEN_PREFIX, PARTICIPANT_TOKEN_PREFIX, SPACE_TOKEN_PREFIX } from "./relay/open/relay-failure.ts"
import { relayed } from "./relay/relay-transport.ts"
import { watchLeaving } from "./sessions/leave.ts"
import { applyCachedTheme } from "./settings/prefs-apply.ts"
import { swipeBackToTasks } from "./shell/back/back-swipe.ts"
import { captureErrors } from "./shell/crash-log.ts"
import { CrashBoundary } from "./shell/crash-screen.tsx"
import { refuseSpaceFromLink } from "./shell/layout.ts"
import "./tailwind.css"
import { preloadTerminal } from "./terminal/term-pool.ts"
import { toast } from "./ui.ts"
import { watchUnsent } from "./unsent/claim.ts"

const localeReady = ensureLocale(locale.get()).catch(() => {})
installPerfGlobal()
captureErrors()
noteFailedPreloads()
reloadOnStaleChunk()
applyCachedTheme()
const root = createRoot(document.getElementById("root") as HTMLElement)
followVisualViewport()
longPressOpensMenus()
swipeBackToTasks()
revealScrollbarsOnScroll()
watchLeaving()
trapDialogFocus()
holdDialogFocus()
installTooltips()
const show = (node: ReactNode) =>
  root.render(
    <StrictMode>
      <CrashBoundary>{node}</CrashBoundary>
    </StrictMode>,
  )
function start(token: string): void {
  const client = new BridgeClient(bridgeUrl(), token)
  const model = new AppModel(client)
  client.on("prompt", (data) => {
    void requireChunk(import("./transcript/prompt-dialog.tsx")).then(({ isPromptPush, openPrompt }) => {
      if (isPromptPush(data)) openPrompt(client, data)
    })
  })
  watchPanel(model, client)
  watchOwner(client)
  watchBridgeVersion(
    client,
    browserDeps((run) => toast(t("newBuild.title"), "info", { label: t("newBuild.reload"), run })),
  )
  if (model.selection.get().taskId) preloadTerminal()
  followDirect(client, token, bridgeUrl())
  resumeStarts(model)
  client.start()
  void localeReady.then(() => {
    watchUnsent(model)
    show(<App model={model} />)
    void requireChunk(import("./sessions/archive/far-archive.tsx")).then(({ watchFarArchives }) =>
      watchFarArchives(model),
    )
  })
}

function startGuest(token: string): void {
  const client = new BridgeClient(bridgeUrl(), token)
  const model = new AppModel(client, { cacheBoot: false })
  client.start()
  void Promise.all([localeReady, requireChunk(import("./relay/guest-view.tsx"))]).then(([, { GuestApp }]) =>
    show(<GuestApp model={model} />),
  )
}

function startParticipant(token: string): void {
  const client = new BridgeClient(bridgeUrl(), token)
  const model = new AppModel(client, { cacheBoot: false })
  client.start()
  void Promise.all([localeReady, requireChunk(import("./relay/participant/participant-view.tsx"))]).then(
    ([, { ParticipantApp }]) => show(<ParticipantApp model={model} />),
  )
}

function startGuestSpace(token: string): void {
  void Promise.all([
    localeReady,
    requireChunk(import("./spaces/guest/guest-client.ts")),
    requireChunk(import("./spaces/guest/guest-space.tsx")),
  ]).then(([, { GuestSpaceClient }, { GuestSpaceApp }]) => {
    const client = new GuestSpaceClient(bridgeUrl(), token)
    client.start()
    show(<GuestSpaceApp client={client} />)
  })
}

function begin(): void {
  const token = storedToken()
  if (token?.startsWith(GUEST_TOKEN_PREFIX)) startGuest(token)
  else if (token?.startsWith(PARTICIPANT_TOKEN_PREFIX)) startParticipant(token)
  else if (token?.startsWith(SPACE_TOKEN_PREFIX)) startGuestSpace(token)
  else if (token) start(token)
  else if (!relayed && rememberedOpenAuth()) start("")
  else {
    const authCheck = openWithoutToken()
    const passwordCheck = passwordLoginOn()
    void authCheck.then((open) => {
      if (open) {
        rememberOpenAuth(true)
        start("")
        return
      }
      rememberOpenAuth(false)
      void Promise.all([passwordCheck, localeReady, requireChunk(import("./shell/boot/lazy-auth.tsx"))]).then(
        ([password, , { ConnectScreen, LoginScreen }]) => show(password ? <LoginScreen /> : <ConnectScreen />),
      )
    })
  }
}

const linked = computerOfLink(relayed)
if (linked === "unknown") refuseSpaceFromLink()
if (linked !== "switching") begin()
