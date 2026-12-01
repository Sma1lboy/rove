import { currentLang, localeState, setLocaleLang, t, tKeys } from "@sma1lboy/rove-core/i18n/index.ts"
import { useCallback } from "react"
import { useAccessor } from "../lib/use-accessor"

export { DEFAULT_LOCALE, isLocaleId } from "@sma1lboy/rove-core/i18n/catalog.ts"
export type { LocaleId } from "@sma1lboy/rove-core/i18n/catalog.ts"
export { currentLang, setLocaleLang, t, tKeys }

function useLang(): ReturnType<typeof currentLang> {
  return useAccessor(localeState())
}

export function useT(): typeof t {
  const lang = useLang()
  // biome-ignore lint/correctness/useExhaustiveDependencies: `lang` is the invalidation key — t reads it via the store.
  return useCallback<typeof t>((key, params) => t(key, params), [lang])
}
