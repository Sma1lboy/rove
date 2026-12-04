import { en as modsEn, zh as modsZh } from "@sma1lboy/rove-core/i18n/messages/mods.ts"
import { useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { usePageFocus, usePageKeys } from "./pages-kit.ts"
import { PluginsSection } from "./settings-plugins.tsx"
import { page } from "./ui.ts"
import { MODS_PAGE } from "./ui/mods.ts"
import { PAGE_SCROLL, PAGE_TITLE, PG_TOP } from "./ui/page.ts"
import { SETTINGS_BODY } from "./ui/settings.ts"

export function ModsManager({ model }: { model: AppModel }) {
  const copy = useLocale() === "zh" ? modsZh : modsEn
  const root = usePageFocus()
  usePageKeys((e) => {
    if (e.key !== "Escape" || e.target instanceof HTMLInputElement) return false
    page.set(null)
    return true
  })
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
    <div className={`${PAGE_SCROLL} ${MODS_PAGE}`} tabIndex={0} ref={root}>
      <div className={PG_TOP}>
        <h1 className={PAGE_TITLE}>{copy.title}</h1>
      </div>
      <div className={SETTINGS_BODY}>
        <PluginsSection model={model} />
      </div>
    </div>
  )
}
