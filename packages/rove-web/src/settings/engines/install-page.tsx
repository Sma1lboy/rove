import { useEffect, useLayoutEffect, useRef } from "react"
import { onceInstalled } from "../../engine-pick/engine-install.tsx"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { engineIconsChanged } from "../../sessions/engine-icons.ts"
import { InstallScreen } from "../../shell/first-run/install-screen.tsx"
import { useNarrow } from "../../shell/layout.ts"
import { openSettings } from "../../shell/open-actions.ts"
import { createStore } from "../../store.ts"
import { closeDialog, settingsAt, toast } from "../../ui.ts"
import { sectionLabel } from "../settings-label.ts"
import { settingsDeep } from "../settings-rail-state.ts"

const AWAY_MS = 120_000
export const installAt = createStore<string | null>(null)
let showing = 0

export function watchInstall(model: AppModel, id: string, name: string, then?: () => void): void {
  installAt.set(id)
  onceInstalled(id, () => {
    then?.()
    const here = installAt.get() === id
    if (here && showing > 0) return
    if (here) installAt.set(null)
    const open = () => {
      openSettings(model, "engines")
      installAt.set(id)
    }
    toast(t("firstRun.installedAway", { name }), "success", { label: t("firstRun.goSignIn"), run: open }, AWAY_MS)
  })
}

export function EngineInstallPage(props: { model: AppModel; id: string; name: string; reload: () => unknown }) {
  const { model, id, name } = props
  const narrow = useNarrow()
  const leave = () => {
    installAt.set(null)
    props.reload()
  }
  const back = useRef(leave)
  back.current = leave
  useLayoutEffect(() => {
    if (!narrow) return
    settingsDeep.set({ title: name, back: () => back.current() })
    return () => settingsDeep.set(null)
  }, [narrow, name])
  useEffect(() => {
    showing += 1
    return () => {
      showing -= 1
    }
  }, [])
  return (
    <InstallScreen
      model={model}
      only={{
        id,
        back: narrow ? "" : sectionLabel("engines"),
        onBack: leave,
        onSignIn: () => {
          settingsAt.set(null)
          closeDialog()
        },
        onSignedIn: (watching) => {
          installAt.set(null)
          engineIconsChanged()
          if (watching) openSettings(model, "engines")
        },
      }}
    />
  )
}
