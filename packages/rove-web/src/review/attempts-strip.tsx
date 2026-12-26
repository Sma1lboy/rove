import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { attemptsOf } from "../diff/compare-data.ts"
import { t, useLocale } from "../i18n/index.ts"
import { useEveryRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { openCompare } from "../shell/layout.ts"
import { ATTEMPTS_STRIP } from "../ui/review/compare.ts"
import { StatusDots } from "../ui/status/status-dots.tsx"

export function AttemptsStrip({ model, taskId, groupId }: { model: AppModel; taskId: string; groupId: string }) {
  useLocale()
  const round = attemptsOf(useEveryRow(model), groupId)
  if (round.length < 2 || !round.some((row) => row.id === taskId)) return null
  return (
    <nav className={ATTEMPTS_STRIP} aria-label={t("compare.menu")}>
      {round.map((row, i) => (
        <Button
          key={row.id}
          variant="pill"
          hit="none"
          className="touch:min-h-11"
          aria-current={row.id === taskId}
          onClick={() => model.select(row.id)}
        >
          <StatusDots status={row.rowStatus} />
          {i + 1} {row.engine?.name ?? row.label}
          {row.kept && <Mark is="check" className="text-primary" />}
        </Button>
      ))}
      <Button
        variant="link"
        hit="none"
        className="ml-auto inline-flex flex-none touch:min-h-11 touch:items-center whitespace-nowrap"
        onClick={() => openCompare(groupId)}
      >
        {t("compare.strip")}
      </Button>
    </nav>
  )
}
