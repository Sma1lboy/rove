import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type PhoneAction, PhoneActions } from "@sma1lboy/rove-ui/phone.tsx"
import { PENDING_BLOCK } from "@sma1lboy/rove-ui/stale.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { menu } from "../ui.ts"
import { PHONE_ACTION_ROW } from "../ui/phone/phone.tsx"
import { PANE_INSET, PaneSection } from "../ui/shell/pane.tsx"
import { hasNoRepo } from "./code-home.ts"
import { openChanges } from "./open-changes.ts"
import { CommitDone, type PrButton, PrButtons, type PrStripState, prNews, usePrStrip } from "./pr-actions.tsx"
import { changedFiles, commitsAhead } from "./pr-strip.ts"

function phoneActions(buttons: readonly PrButton[]): PhoneAction[] {
  const [first, ...rest] = buttons
  if (!first) return []
  const locked = buttons.some((button) => button.busy)
  const button = ({ action, label, busy, paused, run }: PrButton): PhoneAction => ({
    id: action,
    label,
    ...(busy && !paused ? { busy } : {}),
    disabled: locked,
    onClick: run,
  })
  const more: PhoneAction = {
    label: t("menu.more"),
    glyph: <Mark is="more" />,
    disabled: locked,
    onClick: () =>
      menu.set({ x: 0, y: 0, items: rest.map(({ title, run }) => ({ label: title, run })), fromKeyboard: true }),
  }
  return [...(rest.length > 1 ? [more] : rest.map(button)), { ...button(first), tone: "accent" }]
}

export function PhoneStrip({ model, task, strip }: { model: AppModel; task: TaskRow; strip: PrStripState }) {
  const news = prNews(model, task, strip)
  const done = strip.commit?.kind === "done"
  if (strip.buttons.length === 0 && !strip.reading && !news && !done) return null
  return (
    <div className={`${PHONE_ACTION_ROW} flex-col *:pointer-events-auto`}>
      {news}
      {done && (
        <div className="pb-2">
          <CommitDone strip={strip} />
        </div>
      )}
      {strip.buttons.length > 0 ? (
        <PhoneActions actions={phoneActions(strip.buttons)} />
      ) : (
        strip.reading && <span className={`h-13 flex-none ${PENDING_BLOCK}`} aria-hidden="true" />
      )}
    </div>
  )
}

export function Changed({ task }: { task: TaskRow }) {
  const files = changedFiles(task)
  const commits = commitsAhead(task)
  if (files + commits === 0) return <span className="truncate">{t("files.noChanges")}</span>
  return (
    <>
      <span className="truncate @max-[9rem]:sr-only">{t("files.changed")}</span>
      <span className="flex-none tabular-nums text-muted-foreground">
        {files > 0 ? t("files.changedCount", { count: files }) : t("files.commits", { count: commits })}
      </span>
    </>
  )
}

export function PrStrip({ model, task, narrow = false }: { model: AppModel; task: TaskRow; narrow?: boolean }) {
  const strip = usePrStrip(model, task)
  if (narrow) return <PhoneStrip model={model} task={task} strip={strip} />
  const news = prNews(model, task, strip)
  if (strip.buttons.length === 0 && !strip.reading && !news && strip.commit?.kind !== "done") return null
  return (
    <div data-pr-strip="" onKeyDown={(e) => e.stopPropagation()}>
      <PaneSection
        lead={<Icon name="file-diff" />}
        title={
          !hasNoRepo(task) && (
            <>
              <Changed task={task} />
              <CommitDone strip={strip} />
            </>
          )
        }
        onPress={hasNoRepo(task) ? undefined : () => openChanges(task, ".")}
        tools={<PrButtons strip={strip} />}
      >
        {news && <div className={PANE_INSET}>{news}</div>}
      </PaneSection>
    </div>
  )
}
