/** @jsxImportSource @opentui/react */

import { type ScrollBoxRenderable, TextAttributes } from "@opentui/core"
import { formatChord } from "@sma1lboy/rove-client/keys/chord-glyphs.ts"
import { legendCap } from "@sma1lboy/rove-client/keys/help-groups.ts"
import { findBinding } from "@sma1lboy/rove-client/keys/keybindings.ts"
import { currentPrefixConfiguration } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import {
  detectEngineStatuses,
  probeableEngineIds,
  summarizeEngines,
} from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { gitReady } from "@sma1lboy/rove-core/lib/node/process/apple-git.ts"
import { displayWidth, padEndCells } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import { humanOnlyFix, noEngineFix } from "../../../cli/doctor/doctor-fix"
import { DoctorSuggestions } from "../../component/doctor-suggestions"
import type { QuickTaskResult } from "../../component/quick-task-composer"
import { STRIPE_WORDMARK, STRIPE_WORDMARK_WIDTH } from "../../component/stripe-wordmark"
import { useOptionalFocus } from "../../context/focus"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { FirstTaskStart } from "./first-task-start"

export type WelcomeEnv = {
  readonly engines: readonly VendorId[]
  readonly signedOut: readonly VendorId[]
  readonly git: boolean
}

export async function probeWelcomeEnv(): Promise<WelcomeEnv> {
  const { usable, signedOut } = await probeableEngineIds()
    .then(detectEngineStatuses)
    .then(summarizeEngines)
    .catch(() => ({ usable: [], signedOut: [] }))
  const git = gitReady()
  return { engines: usable, signedOut, git }
}

const WORDMARK_MIN_ROWS = 34

type StepLine = { cap: string; msg: "stepNew" | "stepHelp" | "stepPrefix" }

function newTaskCap(sidebarFocused: boolean, prefix: string | null): string | null {
  if (sidebarFocused) {
    const cap = legendCap("task.new")
    return cap ? formatChord(cap) : null
  }
  const stroke = findBinding("task.new.global")?.prefixKeys?.[0]
  return prefix !== null && stroke ? `${formatChord(prefix)} ${formatChord(stroke)}` : null
}

function stepLines(sidebarFocused: boolean): StepLine[] {
  const lines: StepLine[] = []
  const prefix = currentPrefixConfiguration().key
  const newTask = newTaskCap(sidebarFocused, prefix)
  if (newTask) lines.push({ cap: newTask, msg: "stepNew" })
  const help = legendCap("help.open")
  if (help) lines.push({ cap: formatChord(help), msg: "stepHelp" })
  if (prefix !== null) lines.push({ cap: formatChord(prefix), msg: "stepPrefix" })
  return lines
}

export function WelcomePane(props: {
  probe?: () => Promise<WelcomeEnv>
  onQuickTask?: (repo: string, result: QuickTaskResult) => void
}): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const [env, setEnv] = useState<WelcomeEnv | null>(null)
  const paneRef = useRef<ScrollBoxRenderable | null>(null)
  const [roomy, setRoomy] = useState(false)
  const probe = props.probe ?? probeWelcomeEnv

  // biome-ignore lint/correctness/useExhaustiveDependencies: probe once on mount.
  useEffect(() => {
    let alive = true
    void probe().then((result) => {
      if (alive) setEnv(result)
    })
    return () => {
      alive = false
    }
  }, [])

  const focused = useOptionalFocus()?.focused ?? "sidebar"
  const steps = stepLines(focused === "sidebar")
  const capWidth = Math.max(...[true, false].flatMap(stepLines).map((s) => displayWidth(s.cap)), 0)
  const broken = env !== null && (env.engines.length === 0 || !env.git)
  const engineLine =
    env === null
      ? null
      : env.engines.length > 0
        ? { key: "enginesFound" as const, fg: theme.textMuted, list: env.engines.map(engineDisplayName).join(" · ") }
        : env.signedOut.length > 0
          ? {
              key: "enginesSignedOut" as const,
              fg: theme.warning,
              list: env.signedOut.map(engineDisplayName).join(" · "),
            }
          : { key: "enginesMissing" as const, fg: theme.warning, list: "" }

  return (
    <scrollbox
      ref={(r: ScrollBoxRenderable | null) => {
        paneRef.current = r
      }}
      flexGrow={1}
      contentOptions={{ alignItems: "center" }}
      onSizeChange={() => {
        const pane = paneRef.current
        setRoomy(pane !== null && pane.width >= STRIPE_WORDMARK_WIDTH + 4 && pane.height >= WORDMARK_MIN_ROWS)
      }}
    >
      <box flexDirection="column" flexShrink={0} width="100%" maxWidth={72} paddingLeft={1} paddingRight={1}>
        {roomy ? (
          <box flexDirection="column" paddingTop={1} paddingBottom={1}>
            {STRIPE_WORDMARK.map((row, index) => (
              <text key={String(index)} fg={theme.text} wrapMode="none">
                {row}
              </text>
            ))}
          </box>
        ) : null}
        <text fg={theme.primary} attributes={TextAttributes.BOLD} wrapMode="none">
          {t("workspace.welcome.title")}
        </text>
        <text fg={theme.textMuted} wrapMode="word">
          {t("workspace.welcome.tagline")}
        </text>
        {env && props.onQuickTask ? (
          <FirstTaskStart
            env={env}
            newTaskKey={steps.find((s) => s.msg === "stepNew")?.cap ?? "n"}
            onCreate={props.onQuickTask}
          />
        ) : null}
        <box flexDirection="column" paddingTop={1}>
          {steps.map((step) => (
            <box key={step.msg} flexDirection="row" width="100%" gap={2}>
              <text fg={theme.primary} wrapMode="none">
                {padEndCells(step.cap, capWidth)}
              </text>
              <text fg={theme.textMuted} wrapMode="word">
                {t(`workspace.welcome.${step.msg}`)}
              </text>
            </box>
          ))}
        </box>
        <box paddingTop={1}>
          <text fg={theme.textMuted} wrapMode="word">
            {t("workspace.welcome.worktreeExplain")}
          </text>
        </box>
        {env !== null && engineLine !== null ? (
          <box flexDirection="column" paddingTop={1}>
            <text fg={engineLine.fg} wrapMode="word">
              {t(`workspace.welcome.${engineLine.key}`, { list: engineLine.list })}
            </text>
            {env.git ? null : (
              <text fg={theme.warning} wrapMode="word">
                {t("workspace.welcome.gitMissing")}
              </text>
            )}
            {broken ? (
              <DoctorSuggestions
                fixes={[
                  ...(!env.git ? [humanOnlyFix("git")] : []),
                  ...(env.engines.length === 0 ? [noEngineFix(env.signedOut)] : []),
                ]}
              />
            ) : null}
          </box>
        ) : null}
        <box paddingTop={1}>
          <text fg={theme.textMuted} attributes={TextAttributes.DIM} wrapMode="none">
            {t("workspace.welcome.docsHint")}
          </text>
        </box>
      </box>
    </scrollbox>
  )
}
