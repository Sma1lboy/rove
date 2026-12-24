import type { StepsCard } from "@sma1lboy/rove-core/cards/cards.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useState } from "react"
import { t } from "../i18n/index.ts"
import { MarkdownBody } from "../transcript/markdown/markdown-body.tsx"
import * as s from "../ui/chat/transcript.ts"

function Step({ step, n }: { step: StepsCard["steps"][number]; n?: number }) {
  return (
    <div className={s.CARD_STEP}>
      {step.title ? (
        <p className={s.CARD_STEP_TITLE}>
          {n ? <span className={s.CARD_STEP_NO}>{n}</span> : null}
          {step.title}
        </p>
      ) : null}
      {step.text ? <MarkdownBody source={step.text} /> : null}
    </div>
  )
}

export function StepsCardView({ card, live }: { card: StepsCard | null; live: boolean }) {
  const [at, setAt] = useState(0)
  const [all, setAll] = useState(false)
  const steps = card?.steps ?? []
  const index = Math.min(at, Math.max(0, steps.length - 1))
  const step = steps[index]
  return (
    <section className={live ? s.CARD_LIVE : s.CARD} data-card="steps" data-card-live={live ? "" : undefined}>
      <div className={s.CARD_HEAD}>
        {card?.title || !live ? (
          <p className={s.CARD_TITLE}>{card?.title || t("transcript.cardSteps")}</p>
        ) : (
          <span className={s.CARD_TITLE_PENDING} />
        )}
      </div>
      <Swap on={all} className="block">
        {all ? (
          <div className={s.CARD_STEPS_ALL}>
            {steps.map((one, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: steps only ever grow at the end
              <Step key={i} step={one} n={i + 1} />
            ))}
          </div>
        ) : (
          <div className={s.CARD_STEPS_ONE}>
            <div>
              <Segmented
                label={t("transcript.cardSteps")}
                value={index}
                picks={steps.map((_, i) => ({ value: i, label: String(i + 1) }))}
                onPick={setAt}
              />
            </div>
            <Swap on={index} className={`block ${s.CARD_STEP_ROOM}`}>
              {step ? <Step step={step} /> : null}
            </Swap>
          </div>
        )}
      </Swap>
      {card?.more ? <p className={s.CARD_NOTE}>{t("transcript.cardMoreSteps", { n: card.more })}</p> : null}
      <div className={s.CARD_FOOT}>
        {all ? null : (
          <>
            <Button disabled={index === 0} onClick={() => setAt(index - 1)}>
              {t("transcript.cardPrev")}
            </Button>
            <Button tone="primary" disabled={index >= steps.length - 1} onClick={() => setAt(index + 1)}>
              {t("transcript.cardNext")}
            </Button>
          </>
        )}
        <Button variant="link" className="ml-auto" aria-pressed={all} onClick={() => setAll(!all)}>
          {all ? t("transcript.cardStepByStep") : t("transcript.cardAllSteps")}
        </Button>
      </div>
    </section>
  )
}
