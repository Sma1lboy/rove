import type { AutomationRun } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { codeText } from "@sma1lboy/rove-ui/code-text.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { t } from "../i18n/index.ts"
import { fill, useCopy } from "../mods/pages-kit.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { KICKER } from "../ui/controls/text.ts"
import { RT_RESPONSE, RT_RESPONSE_TEXT, RT_RUN_COUNT, RT_RUN_HEAD, rtResponseClass } from "../ui/pages/routines.ts"
import { LookDots } from "../ui/status/status-dots.tsx"
import { groupRuns } from "./routine-run-log.ts"
import { responseText } from "./routine-run-text.ts"
import { routineLook } from "./routines-data.ts"

export function RoutineRuns(props: {
  runs: readonly AutomationRun[]
  when: (iso: string | undefined) => string
  notice?: string
  pending?: boolean
  stale?: boolean
  of?: string
}) {
  const { auto } = useCopy()
  const { runs, when } = props
  const statusText = (status: string) => (auto.runStatus as Record<string, string>)[status] ?? status
  const responded = runs.filter((run) => run.response)
  const stale = props.stale === true
  if (props.pending)
    return (
      <>
        <h2 className={`${KICKER} text-muted-foreground`}>{t("pages.routineResponses")}</h2>
        <Pending rows={2} row="h-5" />
      </>
    )
  return (
    <>
      {runs[0]?.precheckResult && (
        <Stale key={`precheck ${props.of}`} stale={stale}>
          <PrecheckDetail run={runs[0]} />
        </Stale>
      )}

      <h2 className={`${KICKER} text-muted-foreground`}>{t("pages.routineResponses")}</h2>
      <Stale key={props.of} stale={stale} className="flex flex-col gap-1.5">
        {responded.length === 0 ? (
          <p className="text-muted-foreground">{props.notice ?? codeText(auto.noResponses)}</p>
        ) : (
          groupRuns(responded).map(({ runs: same }) => {
            const run = same[0] as AutomationRun
            const oldest = same.at(-1) as AutomationRun
            return (
              <div key={run.id} className={RT_RESPONSE}>
                <p className={RT_RUN_HEAD}>
                  <LookDots look={routineLook(run.status, true)} />
                  <span>
                    {statusText(run.status)}
                    {same.length > 1 && <span className={RT_RUN_COUNT}>{`×${same.length}`}</span>}
                  </span>
                  <span className="font-mono text-subtle">
                    {same.length > 1 ? `#${run.runNumber}–${oldest.runNumber}` : `#${run.runNumber}`}
                  </span>
                  <span className="text-muted-foreground">{when(run.response?.at)}</span>
                </p>
                <p className={`${RT_RESPONSE_TEXT} ${rtResponseClass(false)}`}>
                  {responseText(run.response?.text ?? "")}
                </p>
              </div>
            )
          })
        )}
      </Stale>
    </>
  )
}

function PrecheckDetail({ run }: { run: AutomationRun }) {
  const { auto } = useCopy()
  const result = run.precheckResult
  if (!result) return null
  const exit = result.timedOut
    ? auto.precheckTimedOut
    : fill(auto.precheckExited, { code: String(result.exitCode ?? "?") })
  const streams = [
    { label: auto.precheckStdout, text: result.stdout },
    { label: auto.precheckStderr, text: result.stderr },
  ].filter((stream) => stream.text.trim().length > 0)
  return (
    <div>
      <h2 className={`${KICKER} text-muted-foreground`}>
        {fill(auto.precheckDetail, { exit, duration: String(result.durationMs) })}
      </h2>
      {streams.length === 0 ? (
        <p className="text-muted-foreground">{auto.precheckNoOutput}</p>
      ) : (
        streams.map((stream) => (
          <p key={stream.label} className={`mono ${rtResponseClass(true)}`}>
            {`${stream.label}: ${stream.text.replace(/\s+$/, "").split("\n").slice(-10).join("\n")}`}
          </p>
        ))
      )}
    </div>
  )
}
