import { storedToken } from "./auth.ts"
import "@fontsource/jetbrains-mono/400.css"
import "@fontsource/jetbrains-mono/500.css"
import "@fontsource/jetbrains-mono/600.css"
import "@fontsource/jetbrains-mono/700.css"
import { type ReactNode, StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./app.tsx"
import { swipeBackToTasks } from "./back-swipe.ts"
import { BridgeClient, bridgeUrl } from "./bridge.ts"
import { ConnectScreen } from "./connect-view.tsx"
import { captureErrors } from "./crash-log.ts"
import { CrashBoundary } from "./crash-screen.tsx"
import { trapDialogFocus } from "./focus-trap.ts"
import { GUEST_TOKEN_PREFIX, GuestApp } from "./guest-view.tsx"
import { isNarrow } from "./layout.ts"
import { watchLeaving } from "./leave.ts"
import { LoginScreen } from "./login-view.tsx"
import { openWithoutToken, passwordLoginOn } from "./login.ts"
import { longPressOpensMenus } from "./long-press.ts"
import { AppModel } from "./model.ts"
import { watchPanel } from "./panel-report.ts"
import { applyCachedTheme } from "./prefs-apply.ts"
import { isPromptPush, openPrompt } from "./prompt-dialog.tsx"
import { revealScrollbarsOnScroll } from "./scroll-reveal.ts"
import { installTooltips } from "./tooltip.ts"
import { reloadOnStaleChunk, watchBridgeVersion } from "./version-reload.ts"
import { followVisualViewport } from "./viewport.ts"
import "./tailwind.css"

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
  if (isNarrow()) model.setTaskShown(false)
  client.on("prompt", (data) => {
    if (isPromptPush(data)) openPrompt(client, data)
  })
  watchPanel(model, client)
  watchBridgeVersion(client)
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
