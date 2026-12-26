import type { Sum } from "@sma1lboy/rove-core/usage-stats/receipt.ts"
import { locale } from "../i18n/index.ts"

const USD_FORMATS = new Map<string, { cents: Intl.NumberFormat; whole: Intl.NumberFormat }>()
export const usd = (n: number): string => {
  const tag = locale.get() === "zh" ? "zh-CN" : "en-US"
  let formats = USD_FORMATS.get(tag)
  if (!formats) {
    formats = {
      cents: new Intl.NumberFormat(tag, { style: "currency", currency: "USD", maximumFractionDigits: 2 }),
      whole: new Intl.NumberFormat(tag, { style: "currency", currency: "USD", maximumFractionDigits: 0 }),
    }
    USD_FORMATS.set(tag, formats)
  }
  return (n < 100 ? formats.cents : formats.whole).format(n)
}
export function sumUsd(sum: Pick<Sum, "usd" | "unpriced">): string {
  if (sum.unpriced === 0) return usd(sum.usd)
  return sum.usd > 0 ? `≥${usd(sum.usd)}` : "—"
}

export interface QuotaWindow {
  readonly kind: string
  readonly label: string
  readonly percent: number
  readonly resetsAt: number | null
}

export { compactTokens, maskAccountName as maskName } from "@sma1lboy/rove-core/lib/pure/display/usage-core.ts"

export type Runway = { readonly kind: "full"; readonly at: number } | { readonly kind: "lasts" }

const MIN_ELAPSED = 0.1

const WINDOW_LABEL = /^(\d+)\s*(h|d)$/

export function runway(window: QuotaWindow, now: number): Runway | null {
  const match = WINDOW_LABEL.exec(window.label.trim())
  if (!match || window.resetsAt === null || window.percent <= 0) return null
  const length = Number(match[1]) * (match[2] === "d" ? 24 : 1) * 3_600_000
  const elapsed = length - (window.resetsAt - now)
  if (!(elapsed >= length * MIN_ELAPSED) || elapsed > length) return null
  if (window.percent >= 100) return { kind: "full", at: now }
  const at = now + ((100 - window.percent) / window.percent) * elapsed
  return at < window.resetsAt ? { kind: "full", at } : { kind: "lasts" }
}
