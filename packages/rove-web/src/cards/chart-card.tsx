import type { ChartCard } from "@sma1lboy/rove-core/cards/cards.ts"
import { useState } from "react"
import { t } from "../i18n/index.ts"
import { Swap } from "../ui/motion.tsx"
import { Segmented } from "../ui/segmented.tsx"
import * as s from "../ui/transcript.ts"

const COLORS = ["var(--accent)", "var(--info)", "var(--success)", "var(--warning)", "var(--merged)", "var(--error)"]
const X_LABELS = 8
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 })
const exact = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 })

function niceStep(raw: number): number {
  const pow = 10 ** Math.floor(Math.log10(raw))
  const f = raw / pow
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow
}

export function chartScale(values: readonly number[]): { min: number; max: number; ticks: number[] } {
  const lo = Math.min(0, ...values)
  const hi = Math.max(0, ...values)
  const step = niceStep((hi - lo || 1) / 4)
  const min = Math.floor(lo / step) * step
  const max = Math.max(Math.ceil(hi / step) * step, min + step)
  const ticks: number[] = []
  for (let v = min; v <= max + step / 2; v += step) ticks.push(Number(v.toPrecision(12)))
  return { min, max, ticks }
}

function Plot({ card }: { card: ChartCard }) {
  const n = card.rows.length
  const k = card.series.length
  const { min, max, ticks } = chartScale(card.rows.flatMap((row) => row.values.filter((v) => v !== null)))
  const y = (v: number): number => 100 - ((v - min) / (max - min)) * 100
  const x = (i: number): number => ((i + 0.5) / Math.max(1, n)) * 100
  const every = Math.max(1, Math.ceil(n / X_LABELS))
  return (
    <div className={s.CHART_GRID}>
      <div className="relative">
        {ticks.map((tick) => (
          <span
            key={tick}
            className={`${s.CHART_AXIS} absolute right-0 -translate-y-1/2`}
            style={{ top: `${y(tick)}%` }}
          >
            {compact.format(tick)}
          </span>
        ))}
      </div>
      <svg
        className="size-full overflow-visible"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        role="img"
        aria-label={card.title || t("transcript.cardChart")}
      >
        {ticks.map((tick) => (
          <line
            key={tick}
            x1="0"
            x2="100"
            y1={y(tick)}
            y2={y(tick)}
            stroke={tick === 0 ? "var(--line-active)" : "var(--line)"}
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {card.series.map((name, si) =>
          card.type === "bar" ? (
            <g key={name} fill={COLORS[si]}>
              {card.rows.map((row, i) => {
                const v = row.values[si]
                if (v === null || v === undefined) return null
                const band = 100 / n
                const width = (band * 0.7) / k
                return (
                  <rect
                    // biome-ignore lint/suspicious/noArrayIndexKey: rows only ever grow at the end
                    key={i}
                    x={i * band + band * 0.15 + si * width}
                    y={Math.min(y(v), y(0))}
                    width={width}
                    height={Math.abs(y(v) - y(0))}
                  />
                )
              })}
            </g>
          ) : (
            <polyline
              key={name}
              fill="none"
              stroke={COLORS[si]}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              points={card.rows
                .flatMap((row, i) => {
                  const v = row.values[si]
                  return v === null || v === undefined ? [] : [`${x(i)},${y(v)}`]
                })
                .join(" ")}
            />
          ),
        )}
      </svg>
      <div className="@container relative col-start-2">
        {card.rows.map((row, i) =>
          i % every === 0 ? (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: rows only ever grow at the end
              key={i}
              className={`${s.CHART_AXIS} absolute top-0 max-w-20 -translate-x-1/2 truncate ${(i / every) % 3 !== 0 ? s.CHART_LABEL_WIDE_ONLY : ""}`}
              style={{ left: `${x(i)}%` }}
            >
              {row.x}
            </span>
          ) : null,
        )}
      </div>
    </div>
  )
}

function DataTable({ card }: { card: ChartCard }) {
  return (
    <div className="h-full overflow-auto">
      <table className={s.MD_TABLE}>
        <thead>
          <tr>
            {[card.x, ...card.series].map((name) => (
              <th key={name} className={s.MD_CELL}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {card.rows.map((row, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows only ever grow at the end
            <tr key={i}>
              <td className={s.MD_CELL}>{row.x}</td>
              {row.values.map((v, vi) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: one cell per series, in series order
                <td key={vi} className={`${s.MD_CELL} tabular-nums`}>
                  {v === null ? "" : exact.format(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ChartCardView({ card, live }: { card: ChartCard | null; live: boolean }) {
  const [view, setView] = useState<"chart" | "table">("chart")
  const last = card?.rows.at(-1)
  return (
    <figure className={live ? s.CARD_LIVE : s.CARD} data-card="chart" data-card-live={live ? "" : undefined}>
      <div className={s.CARD_HEAD}>
        {card?.title || !live ? (
          <figcaption className={s.CARD_TITLE}>
            {card?.title}
            {card?.unit ? <span className={s.CARD_UNIT}>{card.unit}</span> : null}
          </figcaption>
        ) : (
          <span className={s.CARD_TITLE_PENDING} />
        )}
        <Segmented
          label={t("transcript.cardView")}
          value={view}
          picks={[
            { value: "chart", label: t("transcript.cardChart") },
            { value: "table", label: t("transcript.cardTable") },
          ]}
          onPick={setView}
        />
      </div>
      <Swap on={view} className={`block ${s.CARD_BODY}`}>
        {card ? view === "chart" ? <Plot card={card} /> : <DataTable card={card} /> : null}
      </Swap>
      <div className={s.CHART_LEGEND}>
        {card?.series.map((name, si) => {
          const v = last?.values[si]
          return (
            <span key={name} className="inline-flex min-w-0 items-center gap-1.5">
              <span className="size-2 flex-none rounded-full" style={{ background: COLORS[si] }} />
              <span className="truncate">{name}</span>
              {card?.type === "line" && typeof v === "number" ? (
                <span className="text-ink tabular-nums">{exact.format(v)}</span>
              ) : null}
            </span>
          )
        })}
      </div>
    </figure>
  )
}
