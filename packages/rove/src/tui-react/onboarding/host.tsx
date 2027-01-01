/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { currentPrefixConfiguration } from "@sma1lboy/rove-client/keys/keymap-dispatch.ts"
import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import type { ShellKind } from "../../cli/completion-scripts.ts"
import type { WelcomeRequest } from "../../cli/onboarding/welcome.ts"
import { wizardKeyLines } from "../../tui/lib/keyboard-hints"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { useBindings } from "../lib/keymap"
import { type DialogContext, useDialog } from "../ui/dialog"
import { type WelcomeEnv, probeWelcomeEnv } from "../workspace/panes/welcome-pane"
import { EngineWelcomePage } from "./engine-page"

export interface OnboardingChoices {
  readonly completions: boolean
}

type WelcomePageKind = "engine" | "questions" | "keys"

const PAD_X = 1

export function WelcomeDialogView(props: {
  shell: ShellKind | null
  probe?: () => Promise<WelcomeEnv>
  onDone: (choices: OnboardingChoices) => void
  onAnswers?: (choices: OnboardingChoices) => void
}): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const [yes, setYes] = useState(true)
  const [answer, setAnswer] = useState<boolean | null>(null)
  const [page, setPage] = useState<WelcomePageKind>("engine")
  const [env, setEnv] = useState<WelcomeEnv | null>(null)
  const probe = props.probe ?? probeWelcomeEnv
  useEffect(() => {
    let alive = true
    void probe().then((value) => {
      if (alive) setEnv(value)
    })
    return () => {
      alive = false
    }
  }, [probe])

  function confirm(choice: boolean = yes): void {
    if (page === "engine") {
      if (env !== null) setPage(props.shell === null ? "keys" : "questions")
      return
    }
    if (page === "keys") {
      props.onDone({ completions: answer ?? false })
      return
    }
    setAnswer(choice)
    props.onAnswers?.({ completions: choice })
    setPage("keys")
  }

  useBindings(() => ({
    bindings: [
      { key: "up", cmd: () => setYes(true) },
      { key: "k", cmd: () => setYes(true) },
      { key: "down", cmd: () => setYes(false) },
      { key: "j", cmd: () => setYes(false) },
      { key: "return", cmd: () => confirm() },
    ],
  }))

  const label = t("onboarding.completionsLabel", { shell: props.shell ?? "" })

  return (
    <box paddingLeft={PAD_X} paddingRight={PAD_X} gap={1} flexShrink={1}>
      <box flexDirection="column" gap={0} flexShrink={0}>
        <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none">
          {t("onboarding.title")}
        </text>
        <text fg={theme.textMuted} wrapMode="word">
          {t("onboarding.subtitle")}
        </text>
      </box>
      <box flexDirection="column" flexShrink={1}>
        {answer !== null ? (
          <box flexDirection="row" gap={1} paddingBottom={1}>
            <text fg={answer ? theme.success : theme.textMuted} wrapMode="none">
              {answer ? "✓" : "–"}
            </text>
            <text fg={theme.text} wrapMode="none">
              {label}
            </text>
            <text fg={theme.textMuted} wrapMode="none">
              {`· ${t(answer ? "onboarding.queued" : "onboarding.skipped")}`}
            </text>
          </box>
        ) : null}
        {page === "engine" ? (
          <EngineWelcomePage env={env} onContinue={() => confirm()} />
        ) : page === "keys" ? (
          <box flexDirection="column" onMouseUp={() => confirm()}>
            <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="word">
              {t("onboarding.keysTitle")}
            </text>
            {wizardKeyLines(currentPrefixConfiguration().key).map((line) => (
              <text key={line.msg} fg={theme.textMuted} wrapMode="word">
                {t(`onboarding.${line.msg}`, line.params)}
              </text>
            ))}
            <text fg={theme.textMuted} wrapMode="word">
              {t("onboarding.keysNext")}
            </text>
          </box>
        ) : (
          <>
            <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none">
              {label}
            </text>
            <box paddingBottom={1}>
              <text fg={theme.textMuted} wrapMode="word">
                {t("onboarding.completionsExplain")}
              </text>
            </box>
            {[true, false].map((option) => {
              const active = yes === option
              return (
                <box
                  key={String(option)}
                  flexDirection="row"
                  gap={2}
                  paddingLeft={1}
                  paddingRight={1}
                  backgroundColor={active ? theme.primary : undefined}
                  onMouseUp={() => confirm(option)}
                >
                  <text fg={active ? theme.selectedListItemText : theme.text} wrapMode="none">
                    {option ? t("onboarding.optionYes") : t("onboarding.optionNo")}
                  </text>
                </box>
              )
            })}
          </>
        )}
      </box>
      <box paddingBottom={1} flexShrink={0}>
        <text fg={theme.textMuted} attributes={TextAttributes.DIM} wrapMode="none">
          {t(
            page === "engine"
              ? "onboarding.engineLegend"
              : page === "keys"
                ? "onboarding.keysLegend"
                : "onboarding.legend",
          )}
        </text>
      </box>
    </box>
  )
}

function show(dialog: DialogContext, opts: { shell: ShellKind | null; onDone: (c: OnboardingChoices) => void }): void {
  let settled = false
  let confirmed: OnboardingChoices = { completions: false }
  const once = (choices: OnboardingChoices): void => {
    if (settled) return
    settled = true
    opts.onDone(choices)
  }
  dialog.replace(
    () => (
      <WelcomeDialogView
        shell={opts.shell}
        onAnswers={(choices) => {
          confirmed = choices
        }}
        onDone={(choices) => {
          once(choices)
          dialog.clear()
        }}
      />
    ),
    () => once(confirmed),
  )
  dialog.setSize("medium")
}

export const WelcomeDialog = { show }

export function useWelcomeDialog(request: WelcomeRequest | null, onClosed: () => void): void {
  const dialog = useDialog()
  const opened = useRef(false)
  const shell = request?.shell ?? null
  useEffect(() => {
    if (request === null || opened.current) return
    opened.current = true
    WelcomeDialog.show(dialog, {
      shell,
      onDone: (choices) => {
        onClosed()
        void import("../../cli/onboarding/onboarding.ts").then((m) => m.recordWelcomeChoices(choices, shell))
      },
    })
  }, [request, dialog, onClosed, shell])
}
