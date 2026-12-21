import type { LocationCard } from "@sma1lboy/rove-core/cards/cards.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { useContext, useState } from "react"
import { t } from "../i18n/index.ts"
import * as s from "../ui/chat/transcript.ts"
import { CardOpen, useCardHost } from "./card-host.tsx"

type State = "ask" | "finding" | "shared" | "declined" | "failed"
type Why = "denied" | "timeout" | "insecure" | "unavailable"

export function LocationCardView({ card, live }: { card: LocationCard | null; live: boolean }) {
  const host = useCardHost()
  const open = useContext(CardOpen)
  const [state, setState] = useState<State>("ask")
  const reply = (text: string, next: State) => {
    void host?.send(text).then(
      () => setState(next),
      () => setState("failed"),
    )
  }
  const none = (why: Why) =>
    reply(t("transcript.cardLocationNone", { why: t(`transcript.cardLocationWhy.${why}`) }), "declined")
  const allow = () => {
    setState("finding")
    if (!window.isSecureContext || !navigator.geolocation) return none("insecure")
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        reply(
          t("transcript.cardLocationIs", {
            lat: coords.latitude.toFixed(3),
            lon: coords.longitude.toFixed(3),
            meters: String(Math.max(100, Math.round(coords.accuracy))),
            zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }),
          "shared",
        ),
      (error) => none(error.code === 1 ? "denied" : error.code === 3 ? "timeout" : "unavailable"),
      { timeout: 10_000, maximumAge: 60_000 },
    )
  }
  const asking = state === "ask" || state === "finding" || state === "failed"
  const closed = !host || !open
  return (
    <section className={live ? s.CARD_LIVE : s.CARD} data-card="location" data-card-live={live ? "" : undefined}>
      <div className={s.CARD_HEAD}>
        <p className={s.CARD_TITLE}>
          {t("transcript.cardLocationAsk", { name: host?.name || t("transcript.cardLocationBot") })}
        </p>
      </div>
      {card?.reason ? <p className={s.CARD_TEXT}>{card.reason}</p> : null}
      <Swap on={closed && asking ? "closed" : asking ? "ask" : state} className={`flex ${s.CARD_FOOT}`}>
        {!asking ? (
          <span className={s.CARD_NOTE}>
            {t(state === "shared" ? "transcript.cardLocationShared" : "transcript.cardLocationDeclined")}
          </span>
        ) : closed ? (
          <span className={s.CARD_NOTE}>{t("transcript.cardLocationClosed")}</span>
        ) : (
          <>
            <Button tone="primary" disabled={live || state === "finding"} onClick={allow}>
              {t(state === "finding" ? "transcript.cardLocationFinding" : "transcript.cardLocationAllow")}
            </Button>
            <Button
              disabled={live || state === "finding"}
              onClick={() => reply(t("transcript.cardLocationNo"), "declined")}
            >
              {t("transcript.cardLocationDeny")}
            </Button>
            {state === "failed" ? <span className={s.CARD_FOOT_ERROR}>{t("transcript.cardSendFailed")}</span> : null}
          </>
        )}
      </Swap>
      {asking && !closed ? <p className={s.CARD_NOTE}>{t("transcript.cardLocationOnce")}</p> : null}
    </section>
  )
}
