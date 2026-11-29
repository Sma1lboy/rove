import type React from "react"
import { useEffect, useRef, useState } from "react"
import { type ReceiptData, ReceiptSheet } from "./Receipt.tsx"
import { status } from "./paper.tsx"
import { Css } from "./style.tsx"
import { words } from "./words.ts"

interface PanelProps {
  readonly data: ReceiptData & {
    readonly views: readonly { readonly kind: string; readonly title: string; readonly open: boolean }[]
    readonly activeView?: string
    readonly onShowView: (kind: string) => void
  }
  readonly defaultNode: React.ReactNode
  readonly locale: string
}

const ROVE_TABS = ["diff", "files", "quota"]
/** The mockup labels Rove's views twice in Chinese: its own word, then the English one. */
const EN_LABEL: Record<string, string> = { diff: "Diff", files: "Files", quota: "Context" }

/** The right column: the thermal feed first, then Rove's own Diff / Files / Context views. */
export default function Panel({ data, defaultNode, locale }: PanelProps) {
  const w = words(locale)
  const [tab, setTab] = useState<string>("feed")
  const tools = (data.transcript ?? []).flatMap((e) => e.tools.map((t) => ({ ...t, at: e.at })))
  const count = tools.length
  const running = data.statusKind === "running"

  // A new tool call runs the print head: the LED flashes and the slit scans once.
  const seen = useRef({ task: data.taskId, count })
  const [flash, setFlash] = useState(0)
  useEffect(() => {
    const prev = seen.current
    seen.current = { task: data.taskId, count }
    if (prev.task !== data.taskId || count <= prev.count) return
    setFlash(Date.now())
    const t = setTimeout(() => setFlash(0), 460)
    return () => clearTimeout(t)
  }, [count, data.taskId])

  const views = ROVE_TABS.map((k) => data.views.find((v) => v.kind === k)).filter((v) => v !== undefined)
  const show = (kind: string) => {
    setTab(kind)
    if (kind !== "feed") data.onShowView(kind)
  }
  // The wave is the last eight calls' summaries: a long command draws a tall bar.
  const wave = tools.slice(-8).map((t) => 3 + (t.summary.length % 9))
  const st = status(data.statusKind, locale)
  return (
    <div className="rc-root rc-panel">
      <Css />
      <div className="rc-tabs" role="tablist">
        <button type="button" role="tab" className="rc-tab" aria-selected={tab === "feed"} onClick={() => show("feed")}>
          {w("feed")} <em className="rc-tnum">{count}</em>
        </button>
        {views.map((v) => (
          <button
            type="button"
            role="tab"
            key={v.kind}
            className="rc-tab"
            aria-selected={tab === v.kind}
            onClick={() => show(v.kind)}
          >
            {locale === "en" ? v.title : `${v.title} ${EN_LABEL[v.kind] ?? ""}`}
          </button>
        ))}
      </div>
      {tab === "feed" ? (
        <>
          <div className="rc-printer">
            <div className="rc-printer-meta">
              <div className="rc-led-group">
                <span className={`rc-led ${flash ? "flash" : running ? "on" : ""}`} />
                <span>{running ? w("live_feed") : w("feed_status", { s: st.label.toUpperCase() })}</span>
                <span className={`rc-wave ${flash || running ? "on" : ""}`} aria-hidden="true">
                  {wave.map((h, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a bar's place is its identity
                    <i key={i} style={{ height: h }} />
                  ))}
                </span>
              </div>
              <span className="rc-feed rc-tnum">FEED #{String(count).padStart(3, "0")}</span>
            </div>
            <div className={`rc-slit ${flash ? "scan" : ""}`} key={flash} />
          </div>
          <div className="rc-well">
            <ReceiptSheet data={data} tools={tools} fresh={flash ? count - 1 : -1} locale={locale} />
          </div>
        </>
      ) : (
        <div className="rc-view">{defaultNode}</div>
      )}
    </div>
  )
}
