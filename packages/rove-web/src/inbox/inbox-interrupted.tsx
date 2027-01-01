import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { EngineFailure } from "../terminal/failure/engine-failure.tsx"
import { INTERRUPTED_NOTICE } from "../ui/shell/shell.ts"
import type { Card } from "./inbox-data.ts"
import { updateEpisode } from "./inbox-open.ts"
import { isAuto, isInterrupted, isResuming, useResumeInterrupted } from "./interrupted.ts"

export function InboxInterrupted({
  model,
  cards,
  filtered,
}: { readonly model: AppModel; readonly cards: readonly Card[]; readonly filtered: boolean }) {
  const { busy, resume, failure } = useResumeInterrupted(model)
  const rows = cards.map((card) => card.attention).filter(isInterrupted)
  if (rows.length === 0) return null
  const waiting = busy ? [] : rows.filter((row) => isAuto(row))
  const going = rows.filter((row) => isResuming(row)).length
  const resuming = busy || going === rows.length
  const text =
    going > 0
      ? t("inbox.interruptedGoing", { count: going + waiting.length })
      : waiting.length > 1
        ? t("inbox.interruptedAuto", { count: waiting.length })
        : waiting.length === 1
          ? t("inbox.interruptedAutoOne")
          : rows.length === 1
            ? t("inbox.interruptedOne")
            : t("inbox.interrupted", { count: rows.length })
  return (
    <Arrive fresh plain leave={() => true}>
      <output className={INTERRUPTED_NOTICE}>
        <span className="min-w-0 flex-1">{text}</span>
        {waiting.length > 0 ? (
          <Button
            variant="link"
            onClick={() => {
              for (const row of waiting) void updateEpisode(model, row, "hold")
            }}
          >
            {t("workspace.notYet")}
          </Button>
        ) : (
          <Button
            variant="link"
            disabled={resuming}
            onClick={() => void resume(filtered ? rows.map(({ taskId, tabId }) => ({ taskId, tabId })) : undefined)}
          >
            {t(resuming ? "workspace.continuing" : rows.length === 1 ? "workspace.continue" : "inbox.continueAll")}
          </Button>
        )}
        {failure && (
          <div className="basis-full">
            <EngineFailure model={model} failure={failure} busy={resuming} />
          </div>
        )}
      </output>
    </Arrive>
  )
}
