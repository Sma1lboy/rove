import { storedToken } from "./relay/auth.ts"
import "@fontsource/jetbrains-mono/400.css"
import "@fontsource/jetbrains-mono/500.css"
import "@fontsource/jetbrains-mono/600.css"
import "@fontsource/jetbrains-mono/700.css"
import { type ReactNode, StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app.tsx"
import { BridgeClient, bridgeUrl } from "./bridge.ts"
import { browserDeps, reloadOnStaleChunk, watchBridgeVersion } from "./desktop/version-reload.ts"
import { t } from "./i18n/index.ts"
import { trapDialogFocus } from "./lib/focus-trap.ts"
import { longPressOpensMenus } from "./lib/long-press.ts"
import { revealScrollbarsOnScroll } from "./lib/scroll-reveal.ts"
import { installTooltips } from "./lib/tooltip.ts"
import { followVisualViewport } from "./lib/viewport.ts"
import { AppModel } from "./model.ts"
import { watchPanel } from "./panels/panel-report.ts"
import { ConnectScreen } from "./relay/connect-view.tsx"
import { GUEST_TOKEN_PREFIX, GuestApp } from "./relay/guest-view.tsx"
import { LoginScreen } from "./relay/login-view.tsx"
import { openWithoutToken, passwordLoginOn } from "./relay/login.ts"
import { watchLeaving } from "./sessions/leave.ts"
import { applyCachedTheme } from "./settings/prefs-apply.ts"
import { swipeBackToTasks } from "./shell/back-swipe.ts"
import { captureErrors } from "./shell/crash-log.ts"
import { CrashBoundary } from "./shell/crash-screen.tsx"
import { isPromptPush, openPrompt } from "./transcript/prompt-dialog.tsx"
import "./tailwind.css"
import { toast } from "./ui.ts"

captureErrors()
reloadOnStaleChunk()
applyCachedTheme()
const root = createRoot(document.getElementById("root") as HTMLElement)
followVisualViewport()
longPressOpensMenus()
swipeBackToTasks()
revealScrollbarsOnScroll()
watchLeaving()
trapDialogFocus()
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
    if (isPromptPush(data)) openPrompt(client, data)
  })
  watchPanel(model, client)
  watchBridgeVersion(
    client,
    browserDeps((run) => toast(t("newBuild.title"), "info", { label: t("newBuild.reload"), run })),
  )
  client.start()
  show(<App model={model} />)
}

function startGuest(token: string): void {
  const client = new BridgeClient(bridgeUrl(), token)
  const model = new AppModel(client)
  client.start()
  show(<GuestApp model={model} />)
}

const token = storedToken()
if (token?.startsWith(GUEST_TOKEN_PREFIX)) startGuest(token)
else if (token) start(token)
else {
  void Promise.all([openWithoutToken(), passwordLoginOn()]).then(([open, password]) => {
    if (open) start("")
    else show(password ? <LoginScreen /> : <ConnectScreen />)
  })
}
