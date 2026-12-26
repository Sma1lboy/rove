import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { LOAD_FAILED } from "../../i18n/catalogs/load-failed.ts"
import { failedLocale, tFrom, useLocale } from "../../i18n/index.ts"
import { reloadPage } from "../../lib/chunk-load.ts"
import { useStore } from "../../store.ts"
import { TP_ERROR_ACTIONS, TP_ERROR_BANNER } from "../../ui/pages/theme-package.ts"

export function LocaleNotice() {
  const current = useLocale()
  if (useStore(failedLocale) !== current) return null
  return (
    <div className={TP_ERROR_BANNER} role="alert">
      <span className="min-w-0 flex-1 text-destructive">{tFrom(LOAD_FAILED, "body")}</span>
      <div className={TP_ERROR_ACTIONS}>
        <Button onClick={() => void reloadPage()}>{tFrom(LOAD_FAILED, "reload")}</Button>
      </div>
    </div>
  )
}
