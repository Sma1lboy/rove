import { type QuotaAccountView, quotaGroups } from "@sma1lboy/rove-core/lib/usage-core.ts"
import { type CSSProperties, useState } from "react"
import { t } from "./i18n/index.ts"
import { fill } from "./pages-kit.ts"
import { Button } from "./ui/button.tsx"
import { USAGE_TONE, usageBar } from "./ui/shell.ts"
import {
  USG_ALL,
  USG_ALL_CELL,
  USG_BRIEF,
  USG_BRIEF_CELL,
  USG_BRIEF_CELLS,
  USG_BRIEF_NAME,
  USG_CAPS,
  USG_CARD,
  USG_CARDS,
  USG_CARD_HEAD,
  USG_DIM,
  USG_FAINT,
  USG_FULL,
  USG_FULL_HEAD,
  USG_HEAD,
  USG_LIVE,
  USG_METER_HEAD,
  USG_QUOTA_HEAD,
  USG_SPENT,
} from "./ui/usage.ts"
import { type QuotaWindow, runway } from "./usage-data.ts"
import type { UsageRow } from "./usage-view.tsx"

const FOLD_OVER = 8
const FOLD_TO = 5
const CORE_KINDS = ["session", "weekly_all"]

type WindowView = QuotaAccountView["windows"][number]
interface Row {
  readonly account: QuotaAccountView
  readonly raw: readonly QuotaWindow[]
  readonly worst: number
}

const fillOf = (percent: number) => ({ "--fill": `${Math.min(100, Math.max(0, percent))}%` }) as CSSProperties
const Track = ({ view }: { view: Pick<WindowView, "tone" | "percent"> }) => (
  <span className={`block ${usageBar(view.tone)}`} style={fillOf(view.percent)} />
)

function until(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  return minutes < 48 * 60 ? `${Math.round(minutes / 60)}h` : `${Math.round(minutes / 1440)}d`
}

function Meter({ view, raw, now }: { view: WindowView; raw: QuotaWindow | undefined; now: number }) {
  const pace = raw ? runway(raw, now) : null
  const early =
    raw && pace?.kind === "full" && raw.percent < 100
      ? fill(t("usage.full"), {
          time: new Date(pace.at).toLocaleString([], {
            ...(pace.at - now < 20 * 3_600_000 ? {} : { weekday: "short" }),
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
          }),
        })
      : ""
  return (
    <div>
      <div className={USG_METER_HEAD}>
        <span>{view.label}</span>
        <span className={USAGE_TONE[view.tone]}>{view.percentText}</span>
      </div>
      <Track view={view} />
      <div className={USG_FAINT}>
        {raw?.resetsAt != null &&
          fill(t("usage.resets"), { time: view.resetText.replace(/^\D+/, ""), until: until(raw.resetsAt - now) })}
        {early && <span className="text-warning">{` · ${early}`}</span>}
      </div>
    </div>
  )
}

const tagsOf = (account: QuotaAccountView, via: boolean) =>
  [
    account.plan ?? "",
    account.label && !via ? t(`usage.source.${account.source}`) : "",
    account.stale ? t("usage.stale") : "",
  ]
    .filter(Boolean)
    .join(" · ")

function Card({ name, via, rows, now }: { name: string; via: boolean; rows: readonly Row[]; now: number }) {
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set())
  const [more, setMore] = useState(false)
  const [spentOpen, setSpentOpen] = useState(false)
  const lead = rows.find((row) => row.account.active) ?? rows[0]
  const inFull = (row: Row) => (row === lead) !== flipped.has(row.account.id)
  const flip = (id: string) =>
    setFlipped((was) => {
      const next = new Set(was)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const live = rows.filter((row) => row.worst < 100)
  const spent = rows.filter((row) => row.worst >= 100)
  const shown = [...(more || live.length <= FOLD_OVER ? live : live.slice(0, FOLD_TO)), ...(spentOpen ? spent : [])]
  const core = [
    ...new Set(
      rows.flatMap((row) =>
        row.account.windows.filter((_, i) => CORE_KINDS.includes(row.raw[i]?.kind ?? "")).map((w) => w.label),
      ),
    ),
  ]
  const labels = (core.length > 0 ? core : (lead?.account.windows.map((w) => w.label) ?? [])).slice(0, 2)
  const cell = (account: QuotaAccountView, label: string) => {
    const view = account.windows.find((w) => w.label === label)
    return view ? (
      <span key={label} className={USG_BRIEF_CELL} title={`${label} ${view.percentText} ${view.resetText}`}>
        <span className={USG_FAINT}>{label}</span>
        <Track view={view} />
        <span className={`text-right ${USAGE_TONE[view.tone]}`}>{view.percentText}</span>
      </span>
    ) : (
      <span key={label} />
    )
  }
  return (
    <div className={USG_CARD}>
      <div className={USG_CARD_HEAD}>
        <span className={USG_CAPS}>{name}</span>
        <span className={USG_FAINT}>
          {[via ? t("usage.viaMagpie") : "", rows.length > 1 ? fill(t("usage.accounts"), { count: rows.length }) : ""]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      {rows.length > 1 && (
        <div className={USG_ALL}>
          <span className={USG_DIM}>{fill(t("usage.allAccounts"), { count: rows.length })}</span>
          {labels.map((label) => {
            const all = rows.flatMap((row) => row.account.windows.filter((w) => w.label === label))
            const percent = Math.round(all.reduce((sum, w) => sum + w.percent, 0) / Math.max(1, all.length))
            const tone = percent >= 90 ? "crit" : percent >= 70 ? "warn" : "ok"
            return (
              <span key={label} className={USG_ALL_CELL}>
                <span className={USG_FAINT}>{label}</span>
                <Track view={{ tone, percent }} />
                <span className={`text-right ${USAGE_TONE[tone]}`}>{`${percent}%`}</span>
              </span>
            )
          })}
        </div>
      )}
      <div>
        {shown.map((row) => {
          const { account } = row
          const title = account.label || t(`usage.source.${account.source}`)
          const head = (
            <span className={`${USG_BRIEF_NAME} ${row === lead ? "text-ink" : ""}`}>
              {title}
              {account.active && <span className={USG_LIVE}>{` ${t("usage.inUse")}`}</span>}
              <span className={USG_FAINT}>{` ${tagsOf(account, via)}`}</span>
            </span>
          )
          if (rows.length === 1 || inFull(row))
            return (
              <div key={account.id} className={`${USG_FULL} ${row.worst >= 100 ? USG_SPENT : ""}`}>
                {rows.length > 1 && (
                  <Button variant="row" className={USG_FULL_HEAD} aria-expanded="true" onClick={() => flip(account.id)}>
                    {head}
                  </Button>
                )}
                {account.windows.map((view, i) => (
                  <Meter key={view.label} view={view} raw={row.raw[i]} now={now} />
                ))}
              </div>
            )
          return (
            <Button
              key={account.id}
              variant="row"
              className={`${USG_BRIEF} ${row.worst >= 100 ? USG_SPENT : ""}`}
              aria-expanded="false"
              onClick={() => flip(account.id)}
            >
              {head}
              <span className={USG_BRIEF_CELLS}>{labels.map((label) => cell(account, label))}</span>
            </Button>
          )
        })}
      </div>
      {live.length > FOLD_OVER && (
        <Button variant="link" onClick={() => setMore((was) => !was)}>
          {more ? t("usage.accountsFewer") : fill(t("usage.accountsMore"), { count: live.length - FOLD_TO })}
        </Button>
      )}
      {spent.length > 0 && rows.length > 1 && (
        <Button variant="link" aria-expanded={spentOpen} onClick={() => setSpentOpen((was) => !was)}>
          {fill(t(spentOpen ? "usage.atFullHide" : "usage.atFull"), { count: spent.length })}
        </Button>
      )}
    </div>
  )
}

export function Quota({ usage, nameOf }: { usage: readonly UsageRow[]; nameOf: (id: string) => string }) {
  const now = Date.now()
  const groups = quotaGroups(new Map(usage.map((row) => [row.vendor, row])), now)
  if (groups.length === 0) return null
  return (
    <section>
      <div className={USG_QUOTA_HEAD}>
        <h2 className={`${USG_HEAD} mb-0`}>{t("usage.quota")}</h2>
        <span className={USG_FAINT}>{t("usage.quotaHint")}</span>
      </div>
      <div className={USG_CARDS}>
        {groups.map((group) => {
          const row = usage.find((entry) => entry.vendor === group.vendor)
          const raw = (row?.accounts ?? [{ windows: row?.windows ?? [] }])
            .map((account) => account.windows)
            .filter((windows) => windows.length > 0)
          const rows = group.accounts
            .map((account, i) => {
              const windows = raw[i] ?? []
              const core = windows.filter((window) => CORE_KINDS.includes(window.kind))
              return {
                account,
                raw: windows,
                worst: Math.max(0, ...(core.length > 0 ? core : windows).map((w) => w.percent)),
              }
            })
            .sort((a, b) => Number(b.account.active) - Number(a.account.active) || a.worst - b.worst)
          return (
            <Card key={group.vendor} name={row?.name || nameOf(group.vendor)} via={!!group.via} rows={rows} now={now} />
          )
        })}
      </div>
    </section>
  )
}
