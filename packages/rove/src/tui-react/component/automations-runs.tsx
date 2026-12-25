/** @jsxImportSource @opentui/react */

import { MouseButton, type RGBA, TextAttributes } from "@opentui/core"
import { type AutomationRun, routineRunResponseState } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { ReactNode } from "react"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { formatRunStatus, formatWhen } from "./automations-format"
import { MarkdownText } from "./release-notes"

const RUN_TONE: Record<string, "success" | "muted" | "warning" | "error"> = {
  dispatched: "success",
  revived: "success",
  skipped_precheck: "muted",
  skipped_blocked: "muted",
  skipped_cancelled: "muted",
  skipped_missed: "warning",
  skipped_unavailable: "warning",
  dispatch_failed: "error",
  ran: "success",
  script_failed: "error",
}

export function runToneColor(
  status: string,
  theme: { success: RGBA; warning: RGBA; error: RGBA; textMuted: RGBA },
): RGBA {
  const tone = RUN_TONE[status] ?? "muted"
  if (tone === "success") return theme.success
  if (tone === "warning") return theme.warning
  if (tone === "error") return theme.error
  return theme.textMuted
}

export function runGlyph(status: string): string {
  const tone = RUN_TONE[status] ?? "muted"
  if (tone === "success") return "✓"
  if (tone === "error") return "†"
  if (tone === "warning") return "!"
  return "·"
}

function triggerGlyph(trigger: AutomationRun["trigger"]): string {
  if (trigger === "manual") return "▸"
  if (trigger === "webhook" || trigger === "event") return "◆"
  return "·"
}

function outputTail(text: string, limit = 10): string[] {
  const lines = text.replace(/\s+$/, "").split("\n")
  return lines.length > limit ? lines.slice(-limit) : lines
}

function PrecheckDetail(props: { run: AutomationRun | undefined }): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const result = props.run?.precheckResult
  if (!result) return null
  const exit = result.timedOut
    ? t("automations.precheckTimedOut")
    : t("automations.precheckExited", { code: String(result.exitCode ?? "?") })
  const streams = [
    { label: t("automations.precheckStdout"), text: result.stdout },
    { label: t("automations.precheckStderr"), text: result.stderr },
  ].filter((stream) => stream.text.trim().length > 0)
  return (
    <box flexDirection="column" marginTop={1} flexShrink={0}>
      <text attributes={TextAttributes.BOLD} fg={theme.textMuted}>
        {t("automations.precheckDetail", { exit, duration: String(result.durationMs) })}
      </text>
      {streams.length === 0 ? (
        <text fg={theme.textMuted}>{t("automations.precheckNoOutput")}</text>
      ) : (
        streams.map((stream) => (
          <box key={stream.label} flexDirection="row" gap={1}>
            <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
              {`${stream.label}:`}
            </text>
            <text fg={theme.text} flexShrink={1}>
              {outputTail(stream.text).join("\n")}
            </text>
          </box>
        ))
      )}
    </box>
  )
}

export function RunHistory(props: {
  runs: readonly AutomationRun[]
  error: string | null
  now: number
  onOpenTask?: (taskId: string) => void
}): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const runs = props.runs
  return (
    <>
      <text attributes={TextAttributes.BOLD} fg={theme.text}>
        {t("automations.recentRuns")}
      </text>
      {props.error !== null ? (
        <text fg={theme.error} wrapMode="word">
          {t("automations.runsFailed", { message: props.error })}
        </text>
      ) : runs.length === 0 ? (
        <text fg={theme.textMuted}>{t("automations.noRuns")}</text>
      ) : (
        runs.slice(0, 5).map((run) => {
          const pending = routineRunResponseState(run, props.now)
          const note =
            pending === "awaiting"
              ? ` · ${t("automations.responseAwaiting")}`
              : pending === "missing"
                ? ` · ${t("automations.responseMissing")}`
                : ""
          const taskId = run.taskId
          return (
            <box
              key={run.id}
              onMouseUp={(evt: { button: number }) => {
                if (evt.button === MouseButton.LEFT && taskId) props.onOpenTask?.(taskId)
              }}
            >
              <text fg={pending === "missing" ? theme.warning : runToneColor(run.status, theme)}>
                {`${triggerGlyph(run.trigger)} #${run.runNumber} ${formatRunStatus(run.status, t)}${run.tabId ? ` · ${run.tabId}` : ""}${run.event ? ` · ${run.event}` : ""}${run.error ? ` \u2014 ${run.error}` : ""}${note}  ${formatWhen(run.at, props.now)}`}
              </text>
            </box>
          )
        })
      )}
      <PrecheckDetail run={runs[0]} />
    </>
  )
}

export function RunResponses(props: { runs: readonly AutomationRun[]; now: number }): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const answered = props.runs.filter((run) => run.response)
  return (
    <>
      <text attributes={TextAttributes.BOLD} fg={theme.text} flexShrink={0}>
        {t("automations.responses")}
      </text>
      {answered.length === 0 ? (
        <text fg={theme.textMuted}>{t("automations.noResponses")}</text>
      ) : (
        <scrollbox flexGrow={1} flexShrink={1} flexBasis={0}>
          {answered.map((run) => (
            <box key={run.id} flexDirection="column" marginBottom={1} flexShrink={0}>
              <text fg={runToneColor(run.status, theme)} wrapMode="none">
                {`#${run.runNumber} ${formatRunStatus(run.status, t)} · ${formatWhen(run.response?.at, props.now)}`}
              </text>
              <MarkdownText content={run.response?.text ?? ""} />
            </box>
          ))}
        </scrollbox>
      )}
    </>
  )
}
