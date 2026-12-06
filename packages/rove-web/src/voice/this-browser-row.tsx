import { t } from "../i18n/index.ts"
import { isTouch } from "../key-hints.ts"
import { Choice } from "../settings-rows.tsx"
import { useStore } from "../store.ts"
import { DICTATE_LABEL } from "./dictate-key.ts"
import { type BrowserDictation, browserDictation, canRecord, setBrowserDictation } from "./this-browser.ts"

function why(here: BrowserDictation, available: boolean): string {
  if (here === "off") return t("voice.browser.why.off")
  if (!canRecord()) return t("voice.browser.why.insecure")
  if (!available) return t("voice.browser.why.noService")
  if (here === "auto" && isTouch()) return t("voice.browser.why.touch")
  return t("voice.browser.why.ready", { key: DICTATE_LABEL })
}

export function ThisBrowserRow({ available }: { available: boolean }) {
  const here = useStore(browserDictation)
  return (
    <Choice
      settingId="voice.thisBrowser"
      label={t("voice.browser.label")}
      hint={why(here, available)}
      value={here}
      picks={(["auto", "on", "off"] as const).map((value) => ({ value, label: t(`voice.browser.${value}`) }))}
      onPick={setBrowserDictation}
    />
  )
}
