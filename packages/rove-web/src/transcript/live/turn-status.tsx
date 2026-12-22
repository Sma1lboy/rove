import { useEffect, useRef, useState } from "react"
import { t } from "../../i18n/index.ts"
import { useSelector } from "../../store.ts"
import { ChatRow } from "../../ui/chat/transcript-row.tsx"
import * as s from "../../ui/chat/transcript.ts"
import { turnProgress } from "../headless-live.ts"
import { runFor } from "../transcript-parts.tsx"
import { QUIET_MS, type TurnFacts, planText, turnText } from "./turn.ts"

export function TurnStatus({
  live,
  since,
  plan,
  sign,
  ...facts
}: TurnFacts & {
  live: string
  since?: number
  plan?: string
  sign?: string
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
  const steps = progress?.plan ? planText(progress.plan) : plan
  const text = turnText(facts, progress?.phase)
  return (
    <ChatRow lead="running" data-tp-part="live-status">
      <span
        className={`${s.LIVE_STATUS_TEXT} ${s.LIVE_STATUS_WRAP} ${facts.running ? s.LIVE_STATUS_UNSEEN : ""}`}
        title={text}
      >
        {text}
      </span>
      {facts.running && (
        <span className={`${s.LIVE_STATUS_TEXT} ${s.LIVE_STATUS_WRAP} ${s.LIVE_STATUS_SEEN}`}>{t("turn.above")}</span>
      )}
      <span className={s.LIVE_STATUS_META}>
        {still >= QUIET_MS && (
          <span className={s.LIVE_STATUS_QUIET} data-tp-part="turn-quiet">
            {t("turn.quiet", { time: runFor(still) })}
          </span>
        )}
        <span className={s.LIVE_STATUS_COUNTS}>
          {steps && (
            <span className={s.CHAT_ROW_WHEN} data-tp-part="turn-plan">
              {steps}
            </span>
          )}
          {ran && (
            <span className={s.CHAT_ROW_WHEN} title={t("turn.ran", { time: ran })} data-tp-part="turn-time">
              {ran}
            </span>
          )}
        </span>
      </span>
    </ChatRow>
  )
}
