import { cn } from "@sma1lboy/rove-ui/cn.ts"
import { useEffect, useRef, useState } from "react"
import { t } from "../../i18n/index.ts"
import { useSelector } from "../../store.ts"
import { ChatRow, RowText } from "../../ui/chat/transcript-row.tsx"
import * as s from "../../ui/chat/transcript.ts"
import { turnProgress } from "../headless-live.ts"
import { runFor } from "./durations.ts"
import { QUIET_MS, type TurnFacts, planText, turnText, waitedText } from "./turn.ts"

export function TurnStatus({
  live,
  since,
  plan,
  sign,
  asks,
  ...facts
}: TurnFacts & {
  live: string
  since?: number
  plan?: string
  sign?: string
  asks?: boolean | undefined
}) {
  const held = useSelector(turnProgress, (all) => all[live])
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seen = useRef({ sign, at: now })
  if (seen.current.sign !== sign) seen.current = { sign, at: Date.now() }
  const progress = held?.progress
  const there = now + (held?.skew ?? 0)
  const started = progress?.startedAt ?? since
  const still = progress ? there - progress.movedAt : sign === undefined ? 0 : now - seen.current.at
  const ran = started === undefined ? null : runFor(there - started)
  if (asks) {
    const waited = since === undefined ? "" : waitedText(now - since)
    return (
      <ChatRow lead="ok" data-tp-part="live-status">
        <span className={s.LIVE_STATUS_TEXT}>{[facts.running, waited].filter(Boolean).join(" · ")}</span>
      </ChatRow>
    )
  }
  const steps = progress?.plan ? planText(progress.plan) : plan
  const text = turnText(facts, progress?.phase)
  return (
    <ChatRow lead="running" className={facts.running ? s.LIVE_STATUS_ROW_SEEN : undefined} data-tp-part="live-status">
      <RowText
        text={text}
        file={facts.file}
        className={`${s.LIVE_STATUS_TEXT} ${facts.running ? s.LIVE_STATUS_UNSEEN : ""}`}
      />
      <span
        className={s.LIVE_STATUS_COUNTS}
        data-turn-extra={facts.running && (still >= QUIET_MS || steps) ? "" : undefined}
      >
        {still >= QUIET_MS && (
          <span className={s.LIVE_STATUS_QUIET} data-tp-part="turn-quiet">
            {t("turn.quiet", { time: runFor(still) })}
          </span>
        )}
        {steps && (
          <span className={cn(s.CHAT_ROW_WHEN, still >= QUIET_MS && s.LIVE_STATUS_PLAN_QUIET)} data-tp-part="turn-plan">
            {steps}
          </span>
        )}
        {ran && (
          <span
            className={cn(s.CHAT_ROW_WHEN, facts.running && s.LIVE_STATUS_UNSEEN)}
            title={t("turn.ran", { time: ran })}
            data-tp-part="turn-time"
          >
            {ran}
          </span>
        )}
      </span>
    </ChatRow>
  )
}
