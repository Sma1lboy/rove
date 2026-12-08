import { type CardKind, cardProblem, readCard } from "@sma1lboy/rove-core/cards/cards.ts"
import { useMemo } from "react"
import { t } from "../i18n/index.ts"
import * as s from "../ui/transcript.ts"
import { ChartCardView } from "./chart-card.tsx"
import { DiagramCardView } from "./diagram-card.tsx"
import { DraftCardView } from "./draft-card.tsx"
import { LocationCardView } from "./location-card.tsx"
import { StepsCardView } from "./steps-card.tsx"
import { WidgetCardView } from "./widget-card.tsx"

function badNote(kind: CardKind, body: string): string {
  const problem = cardProblem(kind, body)
  const why =
    problem.why === "missing" || problem.why === "unusable"
      ? t(`transcript.cardBadWhy.${problem.why}`, { field: problem.field })
      : t(`transcript.cardBadWhy.${problem.why}`)
  return t("transcript.cardBad", { why })
}

export function CardView({ kind, body, open }: { kind: CardKind; body: string; open: boolean }) {
  const data = useMemo(() => readCard(kind, body, open), [kind, body, open])
  if (!data && !open) {
    return (
      <>
        <pre className={s.MD_PRE}>
          <code className="font-mono">{body}</code>
        </pre>
        <p className={s.CARD_NOTE}>{badNote(kind, body)}</p>
      </>
    )
  }
  if (kind === "widget") return <WidgetCardView card={data?.kind === "widget" ? data.card : null} live={open} />
  if (kind === "diagram") return <DiagramCardView card={data?.kind === "diagram" ? data.card : null} live={open} />
  if (kind === "steps") return <StepsCardView card={data?.kind === "steps" ? data.card : null} live={open} />
  if (kind === "draft") return <DraftCardView card={data?.kind === "draft" ? data.card : null} live={open} />
  if (kind === "location") return <LocationCardView card={data?.kind === "location" ? data.card : null} live={open} />
  return <ChartCardView card={data?.kind === "chart" ? data.card : null} live={open} />
}
