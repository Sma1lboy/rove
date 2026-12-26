/** @jsxImportSource @opentui/react */

import { CliRenderEvents, createCliRenderer, setRenderLibPath } from "@opentui/core"
import { createRoot } from "@opentui/react"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type PersistedUiPrefs, readPersistedUiPrefs } from "@sma1lboy/rove-core/lib/node/persisted-ui-prefs.ts"
import { profileMark, profileTick, renderProfileOn } from "@sma1lboy/rove-core/lib/node/process/render-profile.ts"
import { setNarrowBreakpoint } from "@sma1lboy/rove-core/lib/pure/display/narrow-mode.ts"
import { NARROW_BELOW_KEY } from "@sma1lboy/rove-core/state/prefs/narrow-layout.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { loadUserThemes } from "@sma1lboy/rove-core/theme/loader.ts"
import { installClientCrashHandlers, setClientLogContext } from "@sma1lboy/rove-daemon/client/client-log.ts"
import type { UiPrefsPayload } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type ReactNode, useEffect } from "react"
import { connectPaneOrchestrator } from "../../client/connect-pane-orchestrator"
import { applyUserKeybindings, reloadUserKeybindings } from "../../tui/context/keybindings-user"
import { type UiPrefsTarget, applyUiPrefs } from "../../tui/lib/apply-ui-prefs"
import { installEventLoopStallTelemetry } from "../../tui/lib/event-loop-stall"
import {
  hostRenderOptions,
  inlineRenderOptions,
  installBracketedPasteMode,
  installExitRestoreBackstop,
  installOrphanExitWatchdog,
  installPaneExitBackstop,
} from "../../tui/lib/host-render-options"
import { createHostImeOutput } from "../../tui/lib/ime-anchor-output"
import { installedRoveNativeLibPath } from "../../tui/lib/opentui-native"
import { installScreenSelfHeal } from "../../tui/lib/screen-refresh"
import { FocusProvider } from "../context/focus"
import { KVProvider, useOptionalKV } from "../context/kv"
import { KvWriteErrorToasts } from "../context/kv-write-error-toasts"
import { NotificationsProvider } from "../context/notifications"
import {
  ThemeProvider,
  addTheme,
  focusAccent,
  hasTheme,
  selectedTheme,
  setFocusAccent,
  setTheme,
  setThemeMode,
  setTransparentBackground,
  themeMode,
  transparentBackground,
} from "../context/theme"
import { DEFAULT_THEME } from "../context/theme"
import { isLocaleId, setLocaleLang } from "../i18n"
import { DialogProvider } from "../ui/dialog"
import { NarrowLayoutSync } from "./narrow-layout-sync"
import { PaneErrorBoundary } from "./pane-error-boundary"
import { RenderProfiler } from "./render-profiler"

const FALLBACK_THEME = DEFAULT_THEME

interface HostProviderFlags {
  readonly kv?: boolean
  readonly focus?: boolean
  readonly notifications?: boolean
}

interface HostScreen {
  readonly root: () => ReactNode
  readonly onDestroy?: () => void
}

export interface BootPaneHostOpts {
  readonly logContext?: string
  readonly providers?: HostProviderFlags
  readonly inlineRows?: number
  readonly setup: (prefs: PersistedUiPrefs) => HostScreen | Promise<HostScreen>
  readonly afterFirstFrame?: () => void
}

const themeTarget: UiPrefsTarget = {
  selectedTheme,
  hasTheme,
  setTheme,
  reloadUserThemes: () => {
    for (const { name, theme } of loadUserThemes()) addTheme(name, theme)
  },
  themeMode,
  setThemeMode,
  transparentBackground,
  setTransparentBackground,
  focusAccent,
  setFocusAccent,
}

function UiPrefsSync() {
  const follow = useOptionalKV()?.follow
  useEffect(() => {
    let disposed = false
    let orch: RemoteOrchestrator | null = null
    const disposers: Array<() => void> = []
    void (async () => {
      const remote = await connectPaneOrchestrator({
        logTag: "ui-prefs",
        channels: follow ? ["ui-prefs", "keybindings", "state"] : ["ui-prefs", "keybindings"],
      })
      if (!remote) return
      if (disposed) {
        remote.dispose()
        return
      }
      orch = remote
      const applyPrefs = (payload: UiPrefsPayload | null) => {
        if (!payload) return
        applyUiPrefs(themeTarget, payload)
        if (isLocaleId(payload.locale)) setLocaleLang(payload.locale)
      }
      const prefsStore = remote.uiPrefsStore()
      applyPrefs(prefsStore.get())
      disposers.push(prefsStore.subscribe(() => applyPrefs(prefsStore.get())))

      if (follow) {
        const shared = remote.rawChannelSignal("state")
        const adopt = () => {
          const state = (shared.get() as { state?: unknown } | null)?.state
          if (state && typeof state === "object" && !Array.isArray(state)) follow(state as Record<string, unknown>)
        }
        adopt()
        disposers.push(shared.subscribe(adopt))
      }

      const revStore = remote.keybindingsRevStore()
      let lastKeybindingsRev: number | null = revStore.get()
      disposers.push(
        revStore.subscribe(() => {
          const rev = revStore.get()
          if (rev == null || rev === lastKeybindingsRev) return
          const isFirst = lastKeybindingsRev === null
          lastKeybindingsRev = rev
          if (!isFirst) reloadUserKeybindings()
        }),
      )
    })()
    return () => {
      disposed = true
      for (const dispose of disposers) dispose()
      orch?.dispose()
    }
  }, [follow])
  return null
}

export async function bootPaneHost(opts: BootPaneHostOpts): Promise<void> {
  if (opts.logContext) setClientLogContext(opts.logContext)
  installClientCrashHandlers()
  applyUserKeybindings()
  for (const { name, theme } of loadUserThemes()) addTheme(name, theme)

  const prefs = readPersistedUiPrefs(FALLBACK_THEME, hasTheme)
  applyUiPrefs(themeTarget, {
    themeLight: prefs.themeLight,
    themeDark: prefs.themeDark,
    themeMode: prefs.themeMode,
    transparentBackground: prefs.transparent,
    focusAccent: prefs.focusAccent,
  })
  setLocaleLang(prefs.locale)
  setNarrowBreakpoint(loadStateFile()[NARROW_BELOW_KEY])

  const kv = opts.providers?.kv ?? false
  const focus = opts.providers?.focus ?? true
  const notifications = opts.providers?.notifications ?? false

  profileMark("bootPrefs")
  const screen = await opts.setup(prefs)
  profileMark("setupDone")
  const imeOutput = createHostImeOutput({
    platform: process.platform,
    fullscreen: opts.inlineRows === undefined,
    stdout: process.stdout,
  })
  let detachImeOutput = (): void => {}
  const onDestroy = (): void => {
    detachImeOutput()
    imeOutput.flush()
    screen.onDestroy?.()
  }
  const nativeLib = installedRoveNativeLibPath()
  if (nativeLib) setRenderLibPath(nativeLib)
  const renderer = await createCliRenderer({
    ...(opts.inlineRows !== undefined ? inlineRenderOptions(opts.inlineRows, onDestroy) : hostRenderOptions(onDestroy)),
    ...imeOutput.rendererOptions,
  })
  profileMark("rendererCreated")
  detachImeOutput = imeOutput.attach(renderer)
  installScreenSelfHeal({ renderer })
  if (renderProfileOn) {
    renderer.setFrameCallback(async () => {
      profileMark("firstFrame")
      profileTick("frame")
    })
  }

  const body = (
    <>
      <UiPrefsSync />
      <NarrowLayoutSync />
      <KvWriteErrorToasts />
      <PaneErrorBoundary>
        <RenderProfiler id="root">{screen.root()}</RenderProfiler>
      </PaneErrorBoundary>
    </>
  )
  const withDialog = <DialogProvider>{body}</DialogProvider>
  const withNotifications = notifications ? <NotificationsProvider>{withDialog}</NotificationsProvider> : withDialog
  const withFocus = focus ? <FocusProvider initial="sidebar">{withNotifications}</FocusProvider> : withNotifications
  const withKv = kv ? <KVProvider>{withFocus}</KVProvider> : withFocus
  createRoot(renderer).render(<ThemeProvider>{withKv}</ThemeProvider>)
  const afterFirstFrame = opts.afterFirstFrame
  if (afterFirstFrame) renderer.once(CliRenderEvents.FRAME, () => setTimeout(afterFirstFrame, 0))
  installExitRestoreBackstop(renderer)
  installBracketedPasteMode()
  installPaneExitBackstop()
  installOrphanExitWatchdog()
  installEventLoopStallTelemetry()
}
