import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Arrive, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { staleClass } from "@sma1lboy/rove-ui/stale.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t, useLocale } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { closePageOnKey, usePageFocus } from "../mods/pages-kit.ts"
import { openDiff } from "../panels/panel-state.ts"
import { agentless, prMark, statusMark } from "../rail/rail-glyphs.ts"
import { useEngineIcons } from "../sessions/engine-icons.ts"
import type { LandPreflight } from "../sessions/task-flows.tsx"
import { useStatusMarkStyle } from "../shell/status-mark.ts"
import { useStore } from "../store.ts"
import { compareGroup } from "../ui.ts"
import { EngineIcon, type EngineIconData } from "../ui/brand/engine-icon.tsx"
import { Chip } from "../ui/controls/chip.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import {
  CMP_ACTIONS,
  CMP_BRANCH,
  CMP_ENGINE,
  CMP_GRID,
  CMP_HEAD,
  CMP_PROMPT,
  CMP_REPLY,
  CMP_SUMMARY,
  cmpColumnClass,
} from "../ui/review/compare.ts"
import { PAGE_SCROLL, PAGE_TITLE, PG_TOP } from "../ui/shell/page.ts"
import { StatusDots } from "../ui/status/status-dots.tsx"
import {
  type AttemptChanges,
  type AttemptVerdict,
  type DiffReply,
  type OutputReply,
  type VerdictsReply,
  attemptChanges,
  attemptsOf,
  replyExcerpt,
  verdictCue,
} from "./compare-data.ts"
import { CompareDiff } from "./compare-diff.tsx"
import { keepAttempt, landAttempt, unkeepAttempt } from "./compare-keep.tsx"

function useAttemptData(model: AppModel, row: TaskRow) {
  const statusKey = `${row.rowStatus?.kind ?? ""}:${row.rowStatus?.since ?? 0}`
  const changeKey = JSON.stringify(row.changes ?? null)
  const refresh = `${changeKey}|${statusKey}`
  const output = useRemembered<OutputReply>(model, "output.read", { taskId: row.id, limit: 8 }, { cue: statusKey })
  const diff = useRemembered<DiffReply>(model, "diff.files", { taskId: row.id }, { cue: refresh })
  return {
    reply: output.value ? replyExcerpt(output.value) : undefined,
    replyRead: output,
    replyStale: output.stale,
    changes: diff.value ? attemptChanges(diff.value) : null,
    changesStale: diff.stale,
    changesRead: diff,
    refresh,
  }
}

function Changes(props: {
  model: AppModel
  row: TaskRow
  changes: AttemptChanges | null
  stale: boolean
  read: { failed: boolean; error?: string; reload: () => void }
  refresh: string
  onOpen: (path: string) => void
}) {
  const { changes } = props
  if (!changes)
    return <SectionPending failed={props.read.failed} error={props.read.error} row="h-5" onRetry={props.read.reload} />
  if (changes.files.length === 0)
    return (
      <p
        className={`m-0 font-sans text-meta text-subtle ${staleClass(props.stale)}`}
        aria-busy={props.stale || undefined}
      >
        {t("compare.noChanges")}
      </p>
    )
  return (
    <>
      <p className={`${CMP_SUMMARY} ${staleClass(props.stale)}`} aria-busy={props.stale || undefined}>
        <span>{t("compare.files", { count: changes.files.length })}</span>
        {changes.added > 0 && <Chip tone="added">+{changes.added}</Chip>}
        {changes.deleted > 0 && <Chip tone="removed">−{changes.deleted}</Chip>}
        {changes.scope === "working" && <Chip tone="warning">{t("compare.uncommitted")}</Chip>}
      </p>
      <CompareDiff
        model={props.model}
        taskId={props.row.id}
        scope={changes.scope}
        refresh={props.refresh}
        onOpen={props.onOpen}
      />
    </>
  )
}

const VERDICT_POLL_MS = 15_000
const VERDICT_TONE = { PASS: "success", WARN: "warning", BLOCK: "attention", SKIPPED: "muted" } as const
const CHECK_TONE = { passing: "success", pending: "muted", failing: "attention", conflict: "warning" } as const

function Evidence({ row, verdict, stale }: { row: TaskRow; verdict: AttemptVerdict | undefined; stale: boolean }) {
  const checks = prMark(row)?.checks
  if (!checks && !verdict) return null
  const said = verdict && t(`compare.verdict.${verdict.verdict}`, { count: verdict.findings })
  return (
    <p className={CMP_SUMMARY}>
      {checks && <Chip tone={CHECK_TONE[checks]}>{t(`rail.pr.checks.${checks}`)}</Chip>}
      {verdict && said && (
        <span className={staleClass(stale)} aria-busy={stale || undefined}>
          <Chip tone={verdict.current ? VERDICT_TONE[verdict.verdict] : "muted"}>
            {verdict.current ? said : t("compare.outdated", { verdict: said })}
          </Chip>
        </span>
      )}
    </p>
  )
}

function AttemptMark({ model, row, icon }: { model: AppModel; row: TaskRow; icon: EngineIconData | undefined }) {
  const style = useStatusMarkStyle()
  const tabs = useStore(model.tabs)[row.id]
  if (style === "dots" || agentless(row, tabs)) return <StatusDots status={row.rowStatus} />
  return (
    <EngineIcon
      icon={icon}
      name={row.engine?.name}
      status={style === "engine" ? statusMark(row.rowStatus) : undefined}
    />
  )
}

function Attempt(props: {
  model: AppModel
  row: TaskRow
  round: readonly TaskRow[]
  icon: EngineIconData | undefined
  verdict: AttemptVerdict | undefined
  verdictStale: boolean
}) {
  const { model, row, round } = props
  const { reply, replyRead, replyStale, changes, changesStale, changesRead, refresh } = useAttemptData(model, row)
  const { look } = statusMark(row.rowStatus)
  const kept = row.kept === true
  const hasBranch = row.ownsBranch !== false && row.branch !== ""
  const preflight = useRemembered<LandPreflight>(model, "task.landPreflight", hasBranch ? { taskId: row.id } : null, {
    cue: refresh,
  })
  const landed = preflight.value?.landed === true
  const showDiff = (path: string) => {
    model.select(row.id)
    openDiff({ taskId: row.id, path, scope: changes?.scope ?? "working" })
  }
  return (
    <section className={cmpColumnClass(kept)} data-attempt={row.id} aria-current={kept || undefined}>
      <div className={CMP_HEAD}>
        <AttemptMark model={model} row={row} icon={props.icon} />
        <span className={CMP_ENGINE}>{row.engine?.name ?? row.label}</span>
        <span className="flex-none text-meta text-muted-foreground">{t(`compare.status.${look}`)}</span>
        {(landed || kept) && (
          <Swap on={landed} className="ml-auto flex-none font-sans text-meta text-primary">
            {t(landed ? "compare.landed" : "compare.kept")}
          </Swap>
        )}
      </div>
      <span className={CMP_BRANCH} title={row.branch}>
        {row.branch}
      </span>
      {reply === undefined ? (
        <SectionPending
          failed={replyRead.failed}
          error={replyRead.error}
          rows={2}
          row="h-5"
          onRetry={replyRead.reload}
        />
      ) : (
        <p
          className={`${reply ? CMP_REPLY : "m-0 text-muted-foreground"} ${staleClass(replyStale)}`}
          aria-busy={replyStale || undefined}
        >
          {reply || t("compare.noReply")}
        </p>
      )}
      <Evidence row={row} verdict={props.verdict} stale={props.verdictStale} />
      <Changes
        model={model}
        row={row}
        changes={changes}
        stale={changesStale}
        read={changesRead}
        refresh={refresh}
        onOpen={showDiff}
      />
      <div className={CMP_ACTIONS}>
        {hasBranch && !row.noWorktree && !landed && (
          <Button tone="primary" onClick={() => void landAttempt(model, row, round, preflight.reload)}>
            {t("compare.land")}
          </Button>
        )}
        {kept ? (
          <Button hit="tight" onClick={() => void unkeepAttempt(model, row)}>
            {t("compare.unkeep")}
          </Button>
        ) : (
          <Button hit="tight" onClick={() => void keepAttempt(model, row, round)}>
            {t("compare.keep")}
          </Button>
        )}
        <Button hit="tight" onClick={() => model.select(row.id)}>
          {t("compare.terminal")}
        </Button>
        <Button hit="tight" onClick={() => showDiff(".")}>
          {t("compare.diff")}
        </Button>
      </div>
    </section>
  )
}

function useRoundPrompt(model: AppModel, taskId: string | undefined) {
  const read = useRemembered<{ task?: { prompt?: string } }>(model, "task.get", taskId ? { taskId } : null)
  return { prompt: read.value?.task?.prompt?.trim() || null, stale: read.stale }
}

export function CompareView({ model }: { model: AppModel }) {
  useLocale()
  const groupId = useStore(compareGroup)
  const payload = useStore(model.tasks)
  const root = usePageFocus()
  const icons = useEngineIcons(model)
  const round = groupId && payload ? attemptsOf(payload.tasks, groupId) : []
  const verdicts = useRemembered<VerdictsReply>(
    model,
    "verify.verdicts",
    round.length > 0 ? { taskIds: round.map((row) => row.id) } : null,
    { cue: verdictCue(payload?.tasks ?? [], round), poll: VERDICT_POLL_MS },
  )
  const { prompt, stale: promptStale } = useRoundPrompt(model, round[0]?.id)
  return (
    <div
      className={PAGE_SCROLL}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the page takes the TUI page keys while focused
      tabIndex={0}
      ref={root}
      onKeyDown={closePageOnKey}
    >
      <div className={PG_TOP}>
        <h1 className={PAGE_TITLE}>{t("compare.title")}</h1>
        {round.length > 0 && (
          <span className="flex-none font-mono text-meta text-muted-foreground">
            {t("compare.attempts", { count: round.length })}
          </span>
        )}
      </div>
      {prompt && (
        <p className={`${CMP_PROMPT} ${staleClass(promptStale)}`} title={prompt} aria-busy={promptStale || undefined}>
          {prompt}
        </p>
      )}
      {round.length === 0 ? (
        <p className="text-muted-foreground">{t("compare.empty")}</p>
      ) : (
        <div className={CMP_GRID}>
          {round.map((row) => (
            <Arrive key={row.id} fresh={false} leave={() => true}>
              <Attempt
                model={model}
                row={row}
                round={round}
                icon={icons.get(row.engine?.id ?? "")}
                verdict={verdicts.value?.verdicts[row.id]}
                verdictStale={verdicts.stale}
              />
            </Arrive>
          ))}
        </div>
      )}
    </div>
  )
}
