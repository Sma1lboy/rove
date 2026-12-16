import { macDesktopText } from "@sma1lboy/rove-client/keys/mac-desktop-keys.ts"
import { MAC_DESKTOP } from "../browser/desktop-browser.ts"
import type { CopyNamespace } from "../i18n/catalogs/en.ts"
import { lookupTui } from "../i18n/index.ts"

export type { CopyNamespace }

export function tc(ns: CopyNamespace, key: string, params?: Record<string, string | number>): string {
  const found = lookupTui(ns, key) ?? key
  const text = (MAC_DESKTOP ? macDesktopText(found) : found).replaceAll("...", "…")
  return params ? text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match)) : text
}
