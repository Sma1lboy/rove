import { quotaSlot } from "@sma1lboy/rove-core/lib/usage-core.ts"
import type { UsageShow } from "@sma1lboy/rove-core/state/usage-show.ts"
import { t } from "./i18n/index.ts"
import type { UsageRow } from "./usage-view.tsx"

export function engineQuotaDetail(rows: readonly UsageRow[], vendor: string, now: number, show: UsageShow) {
  const row = rows.find((entry) => entry.vendor === vendor)
  if (!row) return undefined
  if (row.accounts?.length && row.accounts.every((account) => account.error || account.stale)) {
    return row.accounts.every((account) => account.error) ? t("usage.readFailed") : t("usage.stale")
  }
  const windows = row.windows.filter((window) => window.resetsAt === null || window.resetsAt > now)
  if (!windows.length) return row.windows.length ? t("usage.stale") : undefined
  const slot = quotaSlot(new Map([[vendor, { ...row, windows }]]), vendor, now, show)
  if (!slot) return undefined
  const { label, percentText, resetText } = slot.chip
  const value = t(show === "left" ? "usage.engineLeft" : "usage.engineUsed", { percent: percentText })
  return [
    label,
    [value, resetText].filter(Boolean).join(" "),
    slot.accounts > 1 ? t("usage.accounts", { count: slot.accounts }) : "",
  ]
    .filter(Boolean)
    .join(" · ")
}
