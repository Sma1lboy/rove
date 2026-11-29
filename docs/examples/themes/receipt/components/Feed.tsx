import { useEffect, useRef, useState } from "react"
import { type ReceiptData, ReceiptSheet } from "./Receipt.tsx"
import { status } from "./paper.tsx"
import { words } from "./words.ts"

/** The selected session's tool calls, each with the time its message was written. */
export const toolsOf = (data: ReceiptData) =>
  (data.transcript ?? []).flatMap((e) => e.tools.map((t) => ({ ...t, at: e.at })))

/** The thermal feed: the printer head over the printed receipt. The desktop panel's first tab and the phone's third. */
export function Feed({ data, locale }: { data: ReceiptData; locale: string }) {
  const w = words(locale)
  const tools = toolsOf(data)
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

  // The wave is the last eight calls' summaries: a long command draws a tall bar.
  const wave = tools.slice(-8).map((t) => 3 + (t.summary.length % 9))
  const st = status(data.statusKind, locale)
  return (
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
  )
}
