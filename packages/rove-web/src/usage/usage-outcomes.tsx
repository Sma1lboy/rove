import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { fill } from "../mods/pages-kit.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { UsageFigure } from "../ui/pages/usage-parts.tsx"
import { USG_DIM, USG_FIGURES, USG_HEAD, USG_NOTE } from "../ui/pages/usage.ts"
import { compactTokens, usd } from "./usage-data.ts"

interface DigestReply {
  readonly outcomes?: {
    readonly merged: number
    readonly closed: number
    readonly abandoned: number
    readonly costPerMerged: { readonly tau: number | null; readonly usd: number | null }
    readonly unpriced: number
  }
}

export function UsageOutcomes({ model, days, cue }: { model: AppModel; days: number; cue: number }) {
  const params = { sinceDays: days }
  const older = async (client: BridgeClient): Promise<DigestReply> => {
    const { outcomes } = await client.request<DigestReply>("repo.digest", params)
    return { outcomes }
  }
  const read = useRemembered<DigestReply>(model, "usage.outcomes", params, { cue, freshMs: 15_000, older })
  const ended = read.value?.outcomes
  return (
    <section>
      <h2 className={USG_HEAD}>{t("usage.outcomes.title")}</h2>
      {!ended ? (
        <SectionPending rows={2} row="h-6" failed={read.failed} error={read.error ?? ""} onRetry={read.reload} />
      ) : ended.merged + ended.closed + ended.abandoned === 0 ? (
        <p className={`m-0 ${USG_DIM}`}>{t("usage.outcomes.empty")}</p>
      ) : (
        <Stale stale={read.stale}>
          <div className={USG_FIGURES}>
            <UsageFigure
              value={ended.costPerMerged.usd === null ? "—" : usd(ended.costPerMerged.usd)}
              label={t("usage.outcomes.usd")}
            />
            <UsageFigure
              value={ended.costPerMerged.tau === null ? "—" : compactTokens(ended.costPerMerged.tau)}
              label={t("usage.outcomes.tau")}
            />
            <UsageFigure value={ended.merged} label={t("usage.outcomes.merged")} />
            <UsageFigure value={ended.closed} label={t("usage.outcomes.closed")} />
            <UsageFigure value={ended.abandoned} label={t("usage.outcomes.abandoned")} />
          </div>
          <div className={USG_NOTE}>
            {t("usage.outcomes.scope")}
            {ended.unpriced > 0 && ` ${fill(t("usage.outcomes.unpriced"), { count: ended.unpriced })}`}
          </div>
        </Stale>
      )}
    </section>
  )
}
