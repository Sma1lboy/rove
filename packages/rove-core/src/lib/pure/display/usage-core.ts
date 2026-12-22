import { type UsageShow, shownPercent } from "../../../state/prefs/usage-show.ts"
import type { EngineQuotaAccount, EngineQuotaUsage, EngineQuotaWindow } from "../../../types/engine.ts"
import { approxCharCells, charWidth, displayWidth, padEndCells } from "./display-width.ts"
import { ratioBar } from "./progress-bar.ts"
import { truncateEndCells } from "./truncate.ts"

export const USAGE_BAR_WIDTH = 10

type UsageTone = "ok" | "warn" | "crit"

export interface UsageRowView {
  readonly label: string
  readonly bar: string
  readonly percentText: string
  readonly resetText: string
  readonly tone: UsageTone
}

const toneOf = (percent: number): UsageTone => (percent >= 95 ? "crit" : percent >= 75 ? "warn" : "ok")

const pad2 = (n: number): string => String(n).padStart(2, "0")

export function formatReset(resetsAt: number | null, nowMs: number): string {
  if (resetsAt == null || resetsAt <= nowMs) return ""
  const d = new Date(resetsAt)
  const clock = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  if (resetsAt - nowMs < 24 * 60 * 60 * 1000) return `→ ${clock}`
  return `→ ${d.getMonth() + 1}/${d.getDate()} ${clock}`
}

export function maskAccountName(name: string): string {
  const at = name.lastIndexOf("@")
  return name ? `${(at > 0 ? name.slice(0, at) : name).slice(0, 2)}•••${at > 0 ? name.slice(at) : ""}` : name
}

const RESET_DEDUPE_MS = 2 * 60 * 1000

function dedupeResets<T extends { readonly resetText: string }>(
  windows: readonly EngineQuotaWindow[],
  rows: readonly T[],
): T[] {
  const seenText = new Set<string>()
  const seenAt: number[] = []
  return rows.map((row, i) => {
    if (!row.resetText) return row
    const resetsAt = windows[i]?.resetsAt ?? null
    const duplicate =
      seenText.has(row.resetText) ||
      (resetsAt != null && seenAt.some((prev) => Math.abs(prev - resetsAt) <= RESET_DEDUPE_MS))
    if (duplicate) return { ...row, resetText: "" }
    seenText.add(row.resetText)
    if (resetsAt != null) seenAt.push(resetsAt)
    return row
  })
}

export interface UsageChipView {
  readonly label: string
  readonly percentText: string
  readonly resetText: string
  readonly tone: UsageTone
}

const chipOf = (w: EngineQuotaWindow, nowMs: number, show: UsageShow): UsageChipView => ({
  label: w.label,
  percentText: `${shownPercent(w.percent, show)}%`,
  resetText: formatReset(w.resetsAt, nowMs),
  tone: toneOf(w.percent),
})

function usageChips(usage: EngineQuotaUsage, nowMs: number, show: UsageShow): UsageChipView[] {
  return dedupeResets(
    usage.windows,
    usage.windows.map((w) => chipOf(w, nowMs, show)),
  )
}

export interface QuotaAccountView {
  readonly id: string
  readonly label: string
  readonly source: EngineQuotaAccount["source"]
  readonly also: readonly EngineQuotaAccount["source"][]
  readonly plan?: string
  readonly active: boolean
  readonly stale: boolean
  readonly error?: string
  readonly windows: readonly (UsageChipView & { readonly percent: number })[]
}

export interface QuotaGroupView {
  readonly vendor: string
  readonly via?: "magpie"
  readonly accounts: readonly QuotaAccountView[]
}

export function quotaGroups(
  usage: ReadonlyMap<string, EngineQuotaUsage>,
  nowMs: number,
  show: UsageShow = "used",
): QuotaGroupView[] {
  return [...usage.entries()].flatMap(([vendor, reading]) => {
    const accounts: readonly EngineQuotaAccount[] = reading.accounts ?? [
      {
        id: "direct",
        label: "",
        source: "direct",
        active: true,
        windows: reading.windows,
        capturedAt: reading.capturedAt,
      },
    ]
    const views = accounts
      .filter((account) => account.windows.length > 0 || account.error)
      .map((account) => ({
        id: account.id,
        label: account.label,
        source: account.source,
        also: account.also ?? [],
        ...(account.plan ? { plan: account.plan } : {}),
        active: account.active === true,
        stale: account.stale === true,
        ...(account.error ? { error: account.error } : {}),
        windows: dedupeResets(
          account.windows,
          account.windows.map((w) => ({ ...chipOf(w, nowMs, show), percent: shownPercent(w.percent, show) })),
        ),
      }))
    return views.length > 0 ? [{ vendor, ...(reading.via ? { via: reading.via } : {}), accounts: views }] : []
  })
}

export interface QuotaSlotView {
  readonly vendor: string
  readonly via?: "magpie"
  readonly accounts: number
  readonly chip: UsageChipView
  readonly percent: number
}

export function quotaSlot(
  usage: ReadonlyMap<string, EngineQuotaUsage>,
  activeVendor: string | undefined,
  nowMs: number,
  show: UsageShow = "used",
): QuotaSlotView | null {
  const readings = [...usage.entries()].filter(([, reading]) => reading.windows.length > 0)
  const [vendor, reading] = readings.find(([id]) => id === activeVendor) ?? readings[0] ?? []
  if (!vendor || !reading) return null
  const tightest = reading.windows.reduce((a, b) => (b.percent > a.percent ? b : a))
  return {
    vendor,
    ...(reading.via ? { via: reading.via } : {}),
    accounts: reading.accounts?.length ?? 1,
    chip: chipOf(tightest, nowMs, show),
    percent: shownPercent(tightest.percent, show),
  }
}

export function narrowUsageChip(
  usage: EngineQuotaUsage,
  nowMs: number,
  show: UsageShow = "used",
): UsageChipView | null {
  const w = usage.windows.find((win) => win.kind === "session") ?? usage.windows[0]
  if (!w) return null
  return {
    label: w.label,
    percentText: `${shownPercent(w.percent, show)}%`,
    resetText: formatReset(w.resetsAt, nowMs),
    tone: toneOf(w.percent),
  }
}

interface FooterVendorFull {
  readonly vendor: string
  readonly chips: UsageChipView[]
}

interface FooterVendorCompact {
  readonly vendor: string
  readonly percentText: string
  readonly tone: UsageTone
}

export type FooterChipsView =
  | { form: "full"; vendors: FooterVendorFull[] }
  | { form: "compact"; vendors: FooterVendorCompact[] }

function fullChipCells(chip: UsageChipView, index: number): number {
  const label = index === 0 ? chip.label : `· ${chip.label}`
  const parts = [displayWidth(label), displayWidth(chip.percentText)]
  if (chip.resetText) parts.push(displayWidth(chip.resetText))
  return parts.reduce((a, b) => a + b, 0) + (parts.length - 1)
}

function fullVendorCells(vendor: FooterVendorFull): number {
  return (
    displayWidth(vendor.vendor) +
    vendor.chips.reduce((sum, chip, i) => sum + fullChipCells(chip, i), 0) +
    vendor.chips.length
  )
}

export function usageChipsBudget(opts: { terminalWidth: number; hintCells: number }): number {
  return Math.max(0, opts.terminalWidth - 4 - opts.hintCells)
}

export function buildFooterChips(opts: {
  usage: ReadonlyMap<string, EngineQuotaUsage>
  budget: number
  nowMs: number
  vendorLabel: (vendor: string) => string
  forceCompact?: boolean
  show?: UsageShow
}): FooterChipsView | null {
  const show = opts.show ?? "used"
  const entries = [...opts.usage.entries()]
    .map(([id, snapshot]) => ({
      vendor: opts.vendorLabel(id).toUpperCase(),
      snapshot,
      chips: usageChips(snapshot, opts.nowMs, show),
    }))
    .filter((entry) => entry.chips.length > 0)
  if (entries.length === 0) return null
  if (!opts.forceCompact) {
    const fulls: FooterVendorFull[] = entries.map((entry) => ({ vendor: entry.vendor, chips: entry.chips }))
    const total = fulls.reduce((sum, v) => sum + fullVendorCells(v), 0) + (fulls.length - 1) * 2
    if (total <= opts.budget) return { form: "full", vendors: fulls }
  }
  const vendors: FooterVendorCompact[] = []
  let remaining = opts.budget
  for (const entry of entries) {
    const chip = narrowUsageChip(entry.snapshot, opts.nowMs, show)
    if (!chip) continue
    const gap = vendors.length > 0 ? 2 : 0
    const need = displayWidth(entry.vendor) + 1 + displayWidth(chip.percentText)
    if (need + gap <= remaining) {
      vendors.push({ vendor: entry.vendor, percentText: chip.percentText, tone: chip.tone })
      remaining -= need + gap
      continue
    }
    const nameBudget = remaining - gap - 1 - displayWidth(chip.percentText)
    if (nameBudget >= 3) {
      vendors.push({
        vendor: truncateEndCells(entry.vendor, nameBudget, approxCharCells),
        percentText: chip.percentText,
        tone: chip.tone,
      })
    }
    break
  }
  return { form: "compact", vendors }
}

export function compactTokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, "")}k`
  if (n < 1_000_000_000) return `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0).replace(/\.0$/, "")}M`
  return `${(n / 1_000_000_000).toFixed(n < 10_000_000_000 ? 2 : 1).replace(/\.?0+$/, "")}B`
}

export interface ContextChipView extends UsageChipView {
  readonly amountText: string
}

export function contextChip(
  usage: { contextTokens: number; contextWindowTokens?: number; approximate?: boolean } | null | undefined,
  show: UsageShow = "used",
): ContextChipView | null {
  if (!usage) return null
  const window = usage.contextWindowTokens
  if (window === undefined || window <= 0) return null
  const used = Math.max(0, usage.contextTokens)
  const percent = Math.min(100, Math.round((used / window) * 100))
  return {
    label: "ctx",
    percentText: `${shownPercent(percent, show)}%${usage.approximate ? "~" : ""}`,
    amountText: `${compactTokens(show === "left" ? Math.max(0, window - used) : used)}/${compactTokens(window)}`,
    resetText: "",
    tone: toneOf(percent),
  }
}

export function usageRows(usage: EngineQuotaUsage, nowMs: number, show: UsageShow = "used"): UsageRowView[] {
  const labelWidth = Math.min(
    8,
    usage.windows.reduce((w, win) => Math.max(w, displayWidth(win.label)), 2),
  )
  return dedupeResets(
    usage.windows,
    usage.windows.map((w) => ({
      label: padEndCells(truncateEndCells(w.label, labelWidth, charWidth), labelWidth),
      bar: ratioBar(shownPercent(w.percent, show) / 100, USAGE_BAR_WIDTH),
      percentText: `${String(shownPercent(w.percent, show)).padStart(3)}%`,
      resetText: formatReset(w.resetsAt, nowMs),
      tone: toneOf(w.percent),
    })),
  )
}
