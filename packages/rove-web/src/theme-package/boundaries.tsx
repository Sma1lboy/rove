import type { ThemeSlotId } from "@sma1lboy/rove-core/theme/package/index.ts"
import { Component, type ErrorInfo, type ReactNode } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t, useLocale } from "../i18n/index.ts"
import { Button } from "../ui/button.tsx"
import { TP_ERROR_ACTIONS, TP_ERROR_BADGE, TP_ERROR_BANNER, TP_ERROR_MSG } from "../ui/theme-package.ts"
import {
  disableThemePackageAfterCrash,
  reportSlotCrash,
  switchToDefaultTheme,
  themePackageStore,
  useThemePackages,
} from "./runtime.ts"

interface OuterProps {
  readonly children: ReactNode
}

interface OuterState {
  readonly tripped: boolean
}

export class ThemePackageBoundary extends Component<OuterProps, OuterState> {
  state: OuterState = { tripped: false }

  static getDerivedStateFromError(error: Error): OuterState | null {
    const cur = themePackageStore.get()
    if (cur.activePack !== null && !cur.disabledByCrash) {
      return { tripped: true }
    }
    throw error
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const cur = themePackageStore.get()
    if (cur.activePack !== null && !cur.disabledByCrash) {
      disableThemePackageAfterCrash(error, info.componentStack ?? undefined)
      this.setState({ tripped: false })
    }
  }

  render() {
    if (this.state.tripped) return null
    return this.props.children
  }
}

interface SlotBoundaryProps {
  readonly packId: string
  readonly slot: ThemeSlotId
  readonly file?: string
  readonly fallback: ReactNode
  readonly children: ReactNode
}

interface SlotBoundaryState {
  readonly crashed: boolean
}

export class SlotErrorBoundary extends Component<SlotBoundaryProps, SlotBoundaryState> {
  state: SlotBoundaryState = { crashed: false }

  static getDerivedStateFromError(): SlotBoundaryState {
    return { crashed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    reportSlotCrash(this.props.packId, this.props.slot, this.props.file, error, info.componentStack ?? undefined)
  }

  render() {
    if (this.state.crashed) return this.props.fallback
    return this.props.children
  }
}

export function ThemePackageErrorBanner({
  client,
  onOpenSettings,
}: {
  readonly client: BridgeClient
  readonly onOpenSettings: () => void
}) {
  useLocale()
  const state = useThemePackages()
  if (state.runtimeErrors.length === 0) return null
  const latest = state.runtimeErrors[state.runtimeErrors.length - 1]
  if (!latest) return null
  const location = [latest.slot, latest.file].filter(Boolean).join(" · ")
  return (
    <div className={TP_ERROR_BANNER} role="alert" data-theme-package-error-banner>
      <span className={TP_ERROR_BADGE}>{t("settings.appearance.themeErrorBadge")}</span>
      <span className="font-semibold text-ink">{latest.packId}</span>
      {location && <span className="text-muted">{location}</span>}
      <span className={TP_ERROR_MSG} title={latest.message}>
        {latest.message}
      </span>
      <div className={TP_ERROR_ACTIONS}>
        <Button variant="link" onClick={onOpenSettings}>
          {t("settings.appearance.themeErrorDetails")}
        </Button>
        <Button variant="action" onClick={() => void switchToDefaultTheme(client)}>
          {t("settings.appearance.themeSwitchDefault")}
        </Button>
      </div>
    </div>
  )
}
