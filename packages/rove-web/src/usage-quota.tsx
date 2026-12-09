import { type QuotaAccountView, quotaGroups } from "@sma1lboy/rove-core/lib/usage-core.ts"
import { type UsageShow, normalizeUsageShow, shownPercent } from "@sma1lboy/rove-core/state/usage-show.ts"
import { IconEye, IconEyeOff } from "@tabler/icons-react"
import { type CSSProperties, Fragment, useState } from "react"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { fill } from "./pages-kit.ts"
import { setPref, usePrefs } from "./prefs.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { Fold, Swap } from "./ui/motion.tsx"
import { Segmented } from "./ui/segmented.tsx"
import { USAGE_TONE, quotaMask, usageBar } from "./ui/shell.ts"
import {
  USG_ACCOUNT_NAME,
  USG_AVG,
  USG_AVG_NAME,
  USG_CAPS,
  USG_CARD,
  USG_CARDS,
  USG_CARD_HEAD,
  USG_CELL,
  USG_CELLS,
  USG_FAINT,
  USG_HEAD,
  USG_LIVE,
  USG_PACE,
  USG_QUOTA_HEAD,
  USG_QUOTA_TOOLS,
  USG_ROW_NAME,
  USG_ROW_NAME_TIGHT,
  USG_ROW_OPEN,
  USG_SPENT,
  USG_WINDOW,
  USG_WINDOW_RESET,
  usgWindows,
} from "./ui/usage.ts"
import { type QuotaWindow, runway } from "./usage-data.ts"
import { setMasked, useMasked } from "./usage-mask.ts"
import type { UsageRow } from "./usage-view.tsx"

const FOLD_OVER = 8
const FOLD_TO = 5
const CORE_KINDS = ["session", "weekly_all"]

type WindowView = QuotaAccountView["windows"][number]
type Gauge = Pick<WindowView, "tone" | "percent" | "percentText">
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

function Cell({ label, view }: { label: string; view: Gauge | undefined }) {
  return (
    <span className={USG_CELL}>
      {view && (
        <>
          <span className={USG_FAINT}>{label}</span>
          <Track view={view} />
          <span className={`text-right ${USAGE_TONE[view.tone]}`}>{view.percentText}</span>
        </>
      )}
    </span>
  )
}

function Windows({ row, now, inset }: { row: Row; now: number; inset: boolean }) {
  const dated = row.account.windows.some((view) => view.resetText)
  return (
    <div className={usgWindows(dated, inset)}>
      {row.account.error && (
        <div className={USG_WINDOW} title={row.account.error}>
          {t("usage.readFailedHint")}
        </div>
      )}
      {row.account.windows.map((view, i) => {
        const raw = row.raw[i]
        const pace = raw && raw.percent < 100 ? runway(raw, now) : null
        return (
          <Fragment key={view.label}>
            <div className={USG_WINDOW}>
              <span>{view.label}</span>
              <Track view={view} />
              <span className={`text-right ${USAGE_TONE[view.tone]}`}>{view.percentText}</span>
              {dated && (
                <span className={USG_WINDOW_RESET}>
                  {raw?.resetsAt != null &&
                    view.resetText &&
                    fill(t("usage.resets"), {
                      time: view.resetText.replace(/^\D+/, ""),
                      until: until(raw.resetsAt - now),
                    })}
                </span>
              )}
            </div>
            {pace?.kind === "full" && (
              <div className={USG_PACE}>
                {fill(t("usage.full"), {
                  time: new Date(pace.at).toLocaleString([], {
                    ...(pace.at - now < 20 * 3_600_000 ? {} : { weekday: "short" }),
                    hour: "2-digit",
                    minute: "2-digit",
                    hourCycle: "h23",
                  }),
                })}
              </div>
            )}
          </Fragment>
        )
      })}
    </div>
  )
}

const tagsOf = (account: QuotaAccountView, via: boolean) =>
  [
    account.plan ?? "",
    account.label && !via ? t(`usage.source.${account.source}`) : "",
    ...account.also.filter((source) => !(via && source === "magpie")).map((source) => t(`usage.source.${source}`)),
    account.error ? t("usage.readFailed") : account.stale ? t("usage.stale") : "",
  ]
    .filter(Boolean)
    .join(" · ")

function Card({
  name,
  via,
  rows,
  now,
  show,
  masked,
}: { name: string; via: boolean; rows: readonly Row[]; now: number; show: UsageShow; masked: boolean }) {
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
  const read = rows.filter((row) => !row.account.error).length
  const average = (label: string): Gauge | undefined => {
    const all = rows.flatMap((row) => row.raw.filter((w) => w.label === label))
    if (all.length === 0) return undefined
    const used = Math.round(all.reduce((sum, w) => sum + w.percent, 0) / all.length)
    const percent = shownPercent(used, show)
    return { tone: used >= 95 ? "crit" : used >= 75 ? "warn" : "ok", percent, percentText: `${percent}%` }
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
      {read > 1 && (
        <div className={USG_AVG}>
          <span className={USG_AVG_NAME}>{fill(t("usage.allAccounts"), { count: read })}</span>
          <span className={USG_CELLS}>
            {labels.map((label) => (
              <Cell key={label} label={label} view={average(label)} />
            ))}
          </span>
        </div>
      )}
      <div>
        {shown.map((row) => {
          const { account } = row
          if (rows.length === 1) return <Windows key={account.id} row={row} now={now} inset={false} />
          const open = inFull(row)
          const tags = tagsOf(account, via)
          const tight = open
            ? undefined
            : account.windows
                .map((view, i) => ({ view, used: row.raw[i]?.percent ?? 0 }))
                .filter(({ view }) => !labels.includes(view.label) && view.tone !== "ok")
                .sort((a, b) => b.used - a.used)[0]?.view
          return (
            <div key={account.id} className={row.worst >= 100 ? USG_SPENT : ""}>
              <Button variant="row" className={USG_ROW_OPEN} aria-expanded={open} onClick={() => flip(account.id)}>
                <span className={tight ? USG_ROW_NAME_TIGHT : USG_ROW_NAME}>
                  <Chevron right={!open} className={USG_FAINT} />
                  <span className={`${USG_ACCOUNT_NAME} ${row === lead ? "text-ink" : ""}`}>
                    {account.label ? (
                      <span className={quotaMask(masked)} data-masked={masked ? "1" : undefined}>
                        {account.label}
                      </span>
                    ) : (
                      t(`usage.source.${account.source}`)
                    )}
                    {account.active && <span className={USG_LIVE}>{` ${t("usage.inUse")}`}</span>}
                    {tight && (
                      <span className={USAGE_TONE[tight.tone]}>
                        {` ${tight.label.split(" · ").at(-1)} ${tight.percentText}`}
                      </span>
                    )}
                    {tags && (
                      <span
                        className={USG_FAINT}
                        title={account.error}
                      >{`${account.active || tight ? " · " : " "}${tags}`}</span>
                    )}
                  </span>
                </span>
                {!open && (
                  <span className={`${USG_CELLS} animate-fade-in motion-reduce:animate-none`}>
                    {labels
                      .map((label) => ({ label, view: account.windows.find((w) => w.label === label) }))
                      .filter((cell, i, all) => cell.view || all.slice(0, i).some((before) => before.view))
                      .map((cell) => (
                        <Cell key={cell.label} label={cell.label} view={cell.view} />
                      ))}
                  </span>
                )}
              </Button>
              <Fold open={open}>
                <Windows row={row} now={now} inset />
              </Fold>
            </div>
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

export function Quota({
  model,
  usage,
  nameOf,
}: { model: AppModel; usage: readonly UsageRow[]; nameOf: (id: string) => string }) {
  const now = Date.now()
  const show = normalizeUsageShow(usePrefs().prefs.usageShow)
  const masked = useMasked()
  const groups = quotaGroups(new Map(usage.map((row) => [row.vendor, row])), now, show)
  if (groups.length === 0) return null
  const cards = groups
    .map((group) => {
      const row = usage.find((entry) => entry.vendor === group.vendor)
      const raw = (row?.accounts ?? [{ windows: row?.windows ?? [] }])
        .filter((account) => account.windows.length > 0 || ("error" in account && account.error))
        .map((account) => account.windows)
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
        .sort(
          (a, b) =>
            Number(!!a.account.error) - Number(!!b.account.error) ||
            Number(b.account.active) - Number(a.account.active) ||
            a.worst - b.worst,
        )
      return { group, name: row?.name || nameOf(group.vendor), rows, size: raw.flat().length }
    })
    .sort((a, b) => b.size - a.size)
  return (
    <section>
      <div className={USG_QUOTA_HEAD}>
        <h2 className={`${USG_HEAD} mb-0`}>{t("usage.quota")}</h2>
        <span className={USG_QUOTA_TOOLS}>
          <Segmented
            label={t("usage.showLabel")}
            value={show}
            picks={[
              { value: "used", label: t("usage.showUsed") },
              { value: "left", label: t("usage.showLeft") },
            ]}
            onPick={(next) => void setPref(model.client, "usageShow", next)}
          />
          <Button
            variant={masked ? "iconOn" : "icon"}
            aria-pressed={masked}
            aria-label={t("usage.maskNames")}
            title={t("usage.maskNames")}
            onClick={() => setMasked(!masked, model.client)}
          >
            <Swap on={masked} className="grid">
              {masked ? <IconEyeOff aria-hidden="true" /> : <IconEye aria-hidden="true" />}
            </Swap>
          </Button>
        </span>
      </div>
      <div className={USG_CARDS}>
        {cards.map(({ group, name, rows }) => (
          <Card key={group.vendor} name={name} via={!!group.via} rows={rows} now={now} show={show} masked={masked} />
        ))}
      </div>
    </section>
  )
}
