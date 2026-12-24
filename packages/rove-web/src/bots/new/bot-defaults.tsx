import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { PhoneChevron } from "@sma1lboy/rove-ui/phone.tsx"
import { SETTINGS_VALUE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { Group, Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { Switch } from "@sma1lboy/rove-ui/switch.tsx"
import { type ReactNode, useId, useState } from "react"
import { t } from "../../i18n/index.ts"
import { useRemembered } from "../../lib/remembered.ts"
import type { AppModel } from "../../model.ts"
import { BOT_SETUP } from "../../ui/chat/bot.ts"
import { NB_RUNS, NB_RUNS_SHEET, NB_RUNS_SUB, NB_RUNS_TEXT } from "../../ui/phone/bot-new.ts"

export interface BotDefaultsProps {
  model: AppModel
  needsGithub: boolean
  engine: ReactNode
  checkins: boolean | null
  onCheckins: (on: boolean) => void
  asks: boolean | null
  onAsks: (on: boolean) => void
  phone?: boolean
}

function useGithub(model: AppModel, needsGithub: boolean) {
  const hub = useRemembered<{ status: { account: string | null } | null }>(model, "github.status", {}).value
  const account = hub?.status?.account
  return { hub, account, missing: needsGithub && !!hub && !account }
}

export function BotDefaults({
  model,
  needsGithub,
  engine,
  checkins,
  onCheckins,
  asks,
  onAsks,
  phone,
}: BotDefaultsProps) {
  const { hub, account, missing } = useGithub(model, needsGithub)
  const asksId = useId()
  const checkinsId = useId()
  return (
    <div className={BOT_SETUP}>
      <Group>
        {engine}
        {checkins === null || asks === null ? (
          <Row label={t("bots.setupKept")} hint={t("bots.setupKeptHint")} />
        ) : (
          <>
            <Row
              label={t("bots.checkins")}
              labelId={checkinsId}
              hint={<Swap on={checkins}>{t(checkins ? "bots.setupCheckins" : "bots.setupQuiet")}</Swap>}
              inline
            >
              <Switch on={checkins} aria-labelledby={checkinsId} onClick={() => onCheckins(!checkins)} />
            </Row>
            <Row
              label={t("bots.asksFirst")}
              labelId={asksId}
              hint={<Swap on={asks}>{t(asks ? "bots.setupAsks" : "bots.setupActs")}</Swap>}
              inline
            >
              <Switch on={asks} aria-labelledby={asksId} onClick={() => onAsks(!asks)} />
            </Row>
          </>
        )}
        {(!phone || account || missing) && (
          <Row
            label={t("bots.setupConnectors")}
            hint={
              phone && !missing ? undefined : (
                <span className={missing ? "text-warning" : undefined}>
                  {t(missing ? "bots.setupNoPrs" : "bots.setupChat")}
                </span>
              )
            }
          >
            {hub && <span className={SETTINGS_VALUE}>{account ? `GitHub · ${account}` : t("bots.setupNoGithub")}</span>}
          </Row>
        )}
      </Group>
    </div>
  )
}

export function runsSummary(engine: string | undefined, checkins: boolean | null, asks: boolean | null): string {
  if (checkins === null || asks === null) return [engine, t("bots.setupKept")].filter(Boolean).join(" · ")
  return [engine, t(checkins ? "bots.checkins" : "bots.runsQuiet"), t(asks ? "bots.runsAsks" : "bots.runsActs")]
    .filter(Boolean)
    .join(" · ")
}

export function BotRunsRow(props: BotDefaultsProps & { engineLabel?: string }) {
  const [open, setOpen] = useState(false)
  const { missing } = useGithub(props.model, props.needsGithub)
  const { checkins, asks } = props
  const note = missing
    ? t("bots.setupNoPrs")
    : checkins
      ? t("bots.setupCheckins")
      : checkins === null
        ? t("bots.setupKeptHint")
        : t("bots.setupQuiet")
  return (
    <>
      <Button variant="row" className={NB_RUNS} aria-haspopup="dialog" data-bot-runs onClick={() => setOpen(true)}>
        <span className={NB_RUNS_TEXT}>
          <span>{runsSummary(props.engineLabel, checkins, asks)}</span>
          <span className={`${NB_RUNS_SUB} ${missing ? "text-warning" : ""}`}>{note}</span>
        </span>
        <PhoneChevron />
      </Button>
      {open && (
        <Sheet label={t("bots.runs")} title={t("bots.runs")} onClose={() => setOpen(false)}>
          {(close) => (
            <div className={NB_RUNS_SHEET}>
              <BotDefaults {...props} phone />
              <SheetRow tone="action" onClick={close}>
                {t("dialog.done")}
              </SheetRow>
            </div>
          )}
        </Sheet>
      )}
    </>
  )
}
