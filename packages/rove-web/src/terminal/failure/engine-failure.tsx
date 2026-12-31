import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import type { TabRow } from "rove-bridge/protocol"
import { chatsAsBot } from "../../bots/bots.ts"
import { BridgeRequestError } from "../../bridge.ts"
import {
  EngineInstallButtons,
  EngineInstallDetails,
  EngineInstallNote,
  useEngineInstall,
  useForgetInstalled,
} from "../../engine-pick/engine-install.tsx"
import { t, useLocale } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { runInShell } from "../../new-session/new-session-shell.ts"
import { openSettings } from "../../shell/open-actions.ts"
import { useSelector, useStore } from "../../store.ts"
import { openNewSessionFrom } from "../../ui.ts"

type ServerFailure = NonNullable<NonNullable<TabRow["exit"]>["failure"]>

export type StartFailure = Omit<ServerFailure, "cause"> & { readonly cause: ServerFailure["cause"] | "setup" | "trust" }

const FIX_LABEL = {
  notInstalled: "engineFailure.install",
  signIn: "engineFailure.login",
  setup: "engineFailure.answer",
  trust: "engineFailure.answer",
  outdated: "engineFailure.update",
} as const

export function startFailureOf(err: unknown): StartFailure | undefined {
  const failure = err instanceof BridgeRequestError ? err.detail?.failure : undefined
  return failure && typeof failure === "object" && "cause" in failure ? (failure as StartFailure) : undefined
}

export function failureLine(failure: StartFailure): string {
  const { cause, engine } = failure
  return t(cause === "unknown" && !failure.output ? "engineFailure.silent" : `engineFailure.${cause}`, { engine })
}

export function useTabFailure(model: AppModel, taskId: string, tabId: string | null): StartFailure | undefined {
  const tab = useStore(model.tabs)[taskId]?.find((row) => row.id === tabId)
  return tab?.engineAlive ? undefined : tab?.exit?.failure
}

export function EngineFailure(props: {
  readonly model: AppModel
  readonly failure: StartFailure
  readonly at?: { readonly taskId: string; readonly tabId: string }
  readonly busy?: boolean
  readonly elsewhere?: boolean
  readonly onRetry?: () => void
  readonly onFix?: () => void
}) {
  useLocale()
  useForgetInstalled()
  const { model, failure, at, busy, onRetry } = props
  const { cause, fix, output } = failure
  const label = cause in FIX_LABEL ? FIX_LABEL[cause as keyof typeof FIX_LABEL] : undefined
  const far = useStore(model.remote).some((task) => task.id === at?.taskId) || props.elsewhere === true
  const installs = cause === "notInstalled" && failure.vendor !== undefined && !far
  const install = useEngineInstall(model, failure.vendor ?? "", onRetry)
  const fixes = !installs && label && (props.onFix || (fix && !far))
  const own = useSelector(model.tasks, (all) => all?.tasks.find((task) => task.id === at?.taskId))
  const under = own && !chatsAsBot(own) ? own.id : undefined
  return (
    <div className="flex min-w-0 flex-col items-start gap-2 text-left font-sans text-meta" data-engine-failure={cause}>
      <ErrorLine className="m-0">{failureLine(failure)}</ErrorLine>
      {output && (
        <pre className="m-0 max-h-24 max-w-full overflow-y-auto whitespace-pre-wrap wrap-anywhere font-mono text-meta text-muted-foreground">
          {output}
        </pre>
      )}
      {installs && <EngineInstallNote install={install} name={failure.engine} />}
      {installs && <EngineInstallDetails install={install} />}
      <div className="flex flex-wrap items-center gap-2 w-narrow:[&_button]:min-h-11 touch:[&_button]:min-h-11">
        {installs && (
          <EngineInstallButtons model={model} install={install} name={failure.engine} under={under} size="sm" primary />
        )}
        {fixes && (
          <Button
            size="sm"
            tone="primary"
            title={fix}
            onClick={props.onFix ?? (() => runInShell(model, fix ?? "", under))}
          >
            {t(label)}
          </Button>
        )}
        {cause === "badCommand" && (
          <Button size="sm" tone="primary" onClick={() => openSettings(model, "engines")}>
            {t("engineFailure.editCommand")}
          </Button>
        )}
        {onRetry && (
          <Button
            size="sm"
            tone={cause === "unknown" || cause === "stopped" ? "primary" : "neutral"}
            busy={busy}
            onClick={onRetry}
          >
            {t(busy ? "engineFailure.retrying" : cause === "stopped" ? "engineFailure.resume" : "workspace.retry")}
          </Button>
        )}
        {at && (
          <Button
            size="sm"
            tone={cause === "usageLimit" ? "primary" : "neutral"}
            onClick={() => openNewSessionFrom({ handoff: at })}
          >
            {t("menu.continueEngine")}
          </Button>
        )}
        {cause !== "badCommand" && cause !== "stopped" && !fixes && !installs && (
          <Button size="sm" onClick={() => openSettings(model, "engines")}>
            {t("workspace.engineSettings")}
          </Button>
        )}
      </div>
    </div>
  )
}
