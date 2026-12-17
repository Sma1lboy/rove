import { Toaster, dismissToast, showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { useEffect } from "react"
import { t } from "../i18n/index.ts"
import { panelExpanded, panelOpen } from "../panels/panel-layout.ts"
import { useMode } from "../sessions/task-colors.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { type ToastDriver, type ToastTone, setToastDriver } from "../ui.ts"
import { LookDots } from "./status-dots.tsx"

export { TOAST_TILE_ACTION, TOAST_TILE_CARD } from "@sma1lboy/rove-ui/toaster.tsx"

export type ToastPlacement = "top-center" | "bottom-left" | "bottom-right"

export function toastPlacement(opts: {
  readonly narrow: boolean
  readonly panelOpen: boolean
  readonly panelExpanded: boolean
}): ToastPlacement {
  if (opts.narrow) return "top-center"
  if (!opts.panelOpen) return "bottom-right"
  return opts.panelExpanded ? "top-center" : "bottom-left"
}

const PLACEMENT_CLASS: Record<ToastPlacement, string> = {
  "bottom-right": "contents",
  "bottom-left":
    "contents [&_[data-sonner-toaster]]:!right-auto [&_[data-sonner-toaster]]:!left-4 [&_[data-sonner-toaster]_[data-sonner-toast]]:justify-start [&_[data-sonner-toaster]_[data-sonner-toast]]:origin-bottom-left",
  "top-center":
    "contents [&_[data-sonner-toaster]]:!bottom-auto [&_[data-sonner-toaster]]:!top-3 [&_[data-sonner-toaster]]:!right-auto [&_[data-sonner-toaster]]:!left-1/2 [&_[data-sonner-toaster]]:!-translate-x-1/2 [&_[data-sonner-toaster]_[data-sonner-toast]]:justify-center [&_[data-sonner-toaster]_[data-sonner-toast]]:origin-top",
}

function ToneIcon({ tone }: { readonly tone: ToastTone }) {
  if (tone === "success") return <LookDots look="done" animate />
  if (tone === "question" || tone === "warning") return <LookDots look="waiting" />
  if (tone === "error") return <LookDots look="error" animate />
  return null
}

const DRIVER: ToastDriver = {
  push: (item, duration, onGone) =>
    showToast(item, {
      duration,
      icon: <ToneIcon tone={item.tone} />,
      dismissLabel: t("dialog.close"),
      onGone: () => onGone(item.id),
    }),
  dismiss: dismissToast,
}

export function ToastHost() {
  const narrow = useNarrow()
  const mode = useMode()
  const open = useStore(panelOpen)
  const expanded = useStore(panelExpanded)
  useEffect(() => {
    setToastDriver(DRIVER)
    return () => setToastDriver(null)
  }, [])
  const placement = toastPlacement({ narrow, panelOpen: open, panelExpanded: expanded })
  return (
    <div className={narrow ? "contents" : PLACEMENT_CLASS[placement]} data-toast-placement={placement}>
      <Toaster narrow={narrow} theme={mode} />
    </div>
  )
}
