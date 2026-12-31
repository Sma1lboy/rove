import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useEffect, useRef } from "react"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { runInShell } from "../new-session/new-session-shell.ts"
import { engineIconsChanged } from "../sessions/engine-icons.ts"
import { createStore, useStore } from "../store.ts"
import { HINT } from "../ui/controls/text.ts"

interface Install {
  readonly busy: boolean
  readonly line?: string
  readonly error?: string
  readonly needsNode?: boolean
  readonly command?: string
}

const installs = createStore<Readonly<Record<string, Install>>>({})

function setInstall(id: string, next?: Install): void {
  const { [id]: _was, ...rest } = installs.get()
  installs.set(next ? { ...rest, [id]: next } : rest)
}

export interface EngineInstall {
  readonly state: Install | undefined
  readonly start: () => void
}

export function useEngineInstall(model: AppModel, id: string, onDone?: () => void): EngineInstall {
  const state = useStore(installs)[id]
  const done = useRef<(() => void) | undefined>(undefined)
  useEffect(() => {
    done.current = onDone
    return () => {
      done.current = undefined
    }
  })
  const start = () => {
    if (installs.get()[id]?.busy) return
    setInstall(id, { busy: true })
    model.client
      /* act-ok: 3 install button has busy */
      .request("engine.install", { id }, (line) => setInstall(id, { busy: true, line }))
      .then(() => {
        setInstall(id)
        engineIconsChanged()
        done.current?.()
      })
      .catch((err: unknown) => {
        const detail = err instanceof BridgeRequestError ? err.detail : undefined
        setInstall(id, {
          busy: false,
          error: err instanceof Error ? err.message : String(err),
          needsNode: err instanceof BridgeRequestError && err.code === "NEEDS_NODE",
          ...(typeof detail?.command === "string" ? { command: detail.command } : {}),
        })
      })
  }
  return { state, start }
}

export function EngineInstallButtons(props: {
  readonly model: AppModel
  readonly install: EngineInstall
  readonly name: string
  readonly under?: string
  readonly size?: "sm" | "md"
  readonly primary?: boolean
}) {
  const { state, start } = props.install
  const { command } = state ?? {}
  return (
    <>
      <Button
        size={props.size}
        tone={props.primary ? "primary" : "neutral"}
        busy={state?.busy}
        aria-label={`${t("engineFailure.install")} ${props.name}`}
        onClick={start}
      >
        {t("engineFailure.install")}
      </Button>
      {command && (
        <Button size={props.size} title={command} onClick={() => runInShell(props.model, command, props.under)}>
          {t("engineFailure.inTerminal")}
        </Button>
      )}
    </>
  )
}

export function EngineInstallNote({ install, name }: { readonly install: EngineInstall; readonly name: string }) {
  const { state } = install
  if (!state) return null
  if (state.busy)
    return (
      <output className={`${HINT} block max-w-full truncate`} data-engine-installing>
        {state.line ?? t("engineFailure.installing")}
      </output>
    )
  if (state.needsNode) return <ErrorLine>{t("engineFailure.needsNode", { engine: name })}</ErrorLine>
  return (
    <ErrorLine className="max-h-24 overflow-y-auto whitespace-pre-wrap">
      {`${t("engineFailure.installFailed", { engine: name })}\n${state.error ?? ""}`}
    </ErrorLine>
  )
}
