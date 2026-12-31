import { Toaster, dismissToast, showToast } from "@sma1lboy/rove-ui/toaster.tsx"
import { useEffect } from "react"
import { t } from "../../i18n/index.ts"
import { useMode } from "../../sessions/task-colors.ts"
import { useNarrow } from "../../shell/layout.ts"
import { type ToastDriver, type ToastTone, setToastDriver } from "../../ui.ts"
import { LookDots } from "../status/status-dots.tsx"

function ToneIcon({ tone }: { readonly tone: ToastTone }) {
  if (tone === "success") return <LookDots look="done" animate />
  if (tone === "question" || tone === "warning") return <LookDots look="waiting" />
  if (tone === "error") return <LookDots look="error" animate />
  return null
}

const DRIVER: ToastDriver = {
  push: (item, duration, onGone) =>
    showToast(
      { ...item, about: item.action?.notice },
      {
        duration,
        icon: <ToneIcon tone={item.tone} />,
        dismissLabel: t("dialog.close"),
        onGone: () => onGone(item.id),
      },
    ),
  dismiss: dismissToast,
}

export function ToastHost() {
  const narrow = useNarrow()
  const mode = useMode()
  useEffect(() => {
    setToastDriver(DRIVER)
    return () => setToastDriver(null)
  }, [])
  return <Toaster narrow={narrow} theme={mode} />
}
