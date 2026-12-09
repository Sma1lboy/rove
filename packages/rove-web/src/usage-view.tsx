import { quotaGroups, quotaSlot } from "@sma1lboy/rove-core/lib/usage-core.ts"
import { type UsageShow, normalizeUsageShow } from "@sma1lboy/rove-core/state/usage-show.ts"
import type { EngineQuotaUsage } from "@sma1lboy/rove-core/types/engine.ts"
import { type CSSProperties, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { everyVisible } from "./every-visible.ts"
import { t } from "./i18n/index.ts"
import { openPage } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { usePrefs } from "./prefs.ts"
import { useStore } from "./store.ts"
import { closeDialog, reducedMotion } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import {
  QUOTA_ACCOUNT_HEAD,
  QUOTA_ACCOUNT_LIVE,
  QUOTA_ACCOUNT_NAME,
  QUOTA_FIGURE,
  QUOTA_GROUP,
  QUOTA_GROUP_HEAD,
  QUOTA_LIVE,
  QUOTA_POP_BODY,
  QUOTA_POP_FOOT,
  QUOTA_RESET,
  QUOTA_TAG,
  QUOTA_WINDOW,
  USAGE_LINE,
  USAGE_LINES,
  USAGE_TONE,
  quotaAccount,
  quotaMask,
  quotaPop,
  quotaWindows,
  usageBar,
} from "./ui/shell.ts"
import { useMasked } from "./usage-mask.ts"

const POLL_MS = 10_000
const LEAVE_MS = 140

export interface UsageRow extends EngineQuotaUsage {
  readonly vendor: string
  readonly name: string
}

const fillOf = (percent: number) => ({ "--fill": `${Math.min(100, Math.max(0, percent))}%` }) as CSSProperties

type Phase = "closed" | "open" | "leaving"
const leave = (now: Phase): Phase => (now !== "open" ? now : reducedMotion() ? "closed" : "leaving")

function openUsage() {
  closeDialog()
  openPage("usage")
}

function above(slot: HTMLElement | null): CSSProperties {
  const box = slot?.getBoundingClientRect()
  return box ? { left: Math.max(8, box.left), bottom: window.innerHeight - box.top + 4 } : {}
}

export function QuotaAccounts({
  usage,
  now,
  show = "used",
}: { usage: readonly UsageRow[]; now: number; show?: UsageShow }) {
  const masked = useMasked()
  const names = new Map(usage.map((row) => [row.vendor, row.name]))
  return quotaGroups(new Map(usage.map((row) => [row.vendor, row])), now, show).map((group) => (
    <section key={group.vendor} className={QUOTA_GROUP}>
      <div className={QUOTA_GROUP_HEAD}>
        <span>{names.get(group.vendor) || group.vendor}</span>
        {group.via && <span className={QUOTA_TAG}>{t("usage.viaMagpie")}</span>}
      </div>
      {group.accounts.map((account) => {
        const dated = account.windows.some((window) => window.resetText)
        const tags = [
          account.plan ?? "",
          account.label ? t(`usage.source.${account.source}`) : "",
          ...account.also.map((source) => t(`usage.source.${source}`)),
          account.error ? t("usage.readFailed") : account.stale ? t("usage.stale") : "",
        ]
          .filter(Boolean)
          .join(" · ")
        return (
          <div key={account.id} className={quotaAccount(account.active)}>
            <div className={QUOTA_ACCOUNT_HEAD}>
              <span
                className={`${QUOTA_ACCOUNT_NAME} ${account.active ? QUOTA_ACCOUNT_LIVE : ""} ${account.label ? quotaMask(masked) : ""}`}
                data-masked={account.label && masked ? "1" : undefined}
              >
                {account.label || t(`usage.source.${account.source}`)}
              </span>
              <span className={QUOTA_TAG} title={account.error}>
                {account.active && <span className={QUOTA_LIVE}>{t("usage.inUse")}</span>}
                {account.active && tags ? " · " : ""}
                {tags}
              </span>
            </div>
            <div className={quotaWindows(dated)}>
              {account.error && (
                <div className={QUOTA_WINDOW} title={account.error}>
                  {t("usage.readFailedHint")}
                </div>
              )}
              {account.windows.map((window) => (
                <div key={window.label} className={QUOTA_WINDOW}>
                  <span>{window.label}</span>
                  <span className={usageBar(window.tone)} style={fillOf(window.percent)} />
                  <span className={`${QUOTA_FIGURE} ${USAGE_TONE[window.tone]}`}>{window.percentText}</span>
                  {dated && <span className={QUOTA_RESET}>{window.resetText}</span>}
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </section>
  ))
}

export function UsageChips({
  model,
  inset = true,
  popover = true,
}: { model: AppModel; inset?: boolean; popover?: boolean }) {
  const { client } = model
  const conn = useStore(client.conn)
  const selected = useStore(model.selection).taskId
  const tasks = useStore(model.tasks)
  const [usage, setUsage] = useState<readonly UsageRow[] | null>(null)
  const [phase, setPhase] = useState<Phase>("closed")
  const open = phase === "open"
  const root = useRef<HTMLDivElement>(null)
  const pop = useRef<HTMLElement>(null)
  useEffect(() => {
    if (conn.state !== "open") return
    let live = true
    const load = () =>
      client
        .request<{ usage: readonly UsageRow[] | null }>("usage.get", {})
        .then((r) => {
          if (live) setUsage(r.usage)
        })
        .catch(() => {})
    void load()
    const stop = everyVisible(POLL_MS, load)
    return () => {
      live = false
      stop()
    }
  }, [client, conn.state])
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      const target = e.target as Node
      if (!root.current?.contains(target) && !pop.current?.contains(target)) setPhase(leave)
    }
    window.addEventListener("pointerdown", away, true)
    return () => window.removeEventListener("pointerdown", away, true)
  }, [open])
  useEffect(() => {
    if (phase !== "leaving") return
    const timer = window.setTimeout(() => setPhase("closed"), LEAVE_MS)
    return () => window.clearTimeout(timer)
  }, [phase])

  const show = normalizeUsageShow(usePrefs().prefs.usageShow)
  const now = Date.now()
  const rows = usage ?? []
  const engine = tasks?.tasks.find((task) => task.id === selected)?.engine?.id ?? undefined
  const slot = quotaSlot(new Map(rows.map((row) => [row.vendor, row])), engine, now, show)
  if (!slot) return null
  const name = rows.find((row) => row.vendor === slot.vendor)?.name || slot.vendor
  const pooled = slot.accounts > 1
  return (
    <div
      ref={root}
      className={`${USAGE_LINES} ${inset ? "px-2" : ""}`}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return
        e.stopPropagation()
        setPhase(leave)
      }}
    >
      <Button
        variant="row"
        className={USAGE_LINE}
        title={`${name} · ${slot.chip.label} ${slot.chip.percentText} ${slot.chip.resetText}`.trim()}
        aria-label={
          popover ? t("usage.quotaDetails", { engine: name, count: slot.accounts }) : `${t("usage.open")}: ${name}`
        }
        aria-haspopup={popover ? "true" : undefined}
        aria-expanded={popover ? open : undefined}
        onClick={() => (!popover ? openUsage() : open ? setPhase(leave) : setPhase("open"))}
      >
        <span className="truncate">
          {name}
          {(slot.via || pooled) && (
            <span className={QUOTA_TAG}>
              {` · ${slot.via ? t("usage.viaMagpie") : t("usage.accounts", { count: slot.accounts })}`}
            </span>
          )}
        </span>
        <span className={usageBar(slot.chip.tone)} style={fillOf(slot.percent)} />
        <span>
          {slot.chip.label} <span className={USAGE_TONE[slot.chip.tone]}>{slot.chip.percentText}</span>
          {show === "left" && ` ${t("usage.left")}`}
        </span>
      </Button>
      {phase !== "closed" &&
        createPortal(
          <section
            ref={pop}
            className={quotaPop(!open)}
            style={above(root.current)}
            aria-label={t("usage.quota")}
            inert={!open || undefined}
          >
            <div className={QUOTA_POP_BODY}>
              <QuotaAccounts usage={rows} now={now} show={show} />
            </div>
            <div className={QUOTA_POP_FOOT}>
              <Button
                variant="action"
                className="w-full"
                onClick={() => {
                  setPhase(leave)
                  openUsage()
                }}
              >
                {t("usage.open")}
              </Button>
            </div>
          </section>,
          document.body,
        )}
    </div>
  )
}
