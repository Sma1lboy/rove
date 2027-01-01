import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useEffect, useRef, useState } from "react"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { runInShell } from "../new-session/new-session-shell.ts"
import { engineIconsChanged } from "../sessions/engine-icons.ts"
import { createStore, useStore } from "../store.ts"
import { BRIEF, HINT } from "../ui/controls/text.ts"

const LOOK_MS = 5_000
const MINUTE = 60_000
const LONG_MS = 2 * MINUTE
const KEPT_LINES = 20

interface Install {
  readonly busy: boolean
  readonly done?: boolean
  readonly since?: number
  readonly heard?: number
  readonly said?: readonly string[]
  readonly error?: string
  readonly needsNode?: boolean
  readonly command?: string
}

const installs = createStore<Readonly<Record<string, Install>>>({})
const watching = new Map<string, Set<() => void>>()
export const installSeen = (id: string): boolean => installs.get()[id] !== undefined

function setInstall(id: string, next?: Install): void {
  const { [id]: _was, ...rest } = installs.get()
  installs.set(next ? { ...rest, [id]: next } : rest)
}

export interface EngineInstall {
  readonly state: Install | undefined
  readonly start: () => void
}

/* act-ok: 3 install button has busy */
export function startInstall(model: AppModel, id: string, op = "engine.install", onDone?: () => void): void {
  if (installs.get()[id]?.busy) return
  const since = Date.now()
  setInstall(id, { busy: true, since, heard: since })
  model.client
    .request(op, { id }, (line) => {
      const said = [...(installs.get()[id]?.said ?? []), line].slice(-KEPT_LINES)
      setInstall(id, { busy: true, since, heard: Date.now(), said })
    })
    .then(() => {
      setInstall(id, { busy: false, done: true })
      engineIconsChanged()
      onDone?.()
      for (const run of watching.get(id) ?? []) run()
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

export function useEngineInstall(model: AppModel, id: string, onDone?: () => void, op?: string): EngineInstall {
  const state = useStore(installs)[id]
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    const run = () => done.current?.()
    const all = watching.get(id) ?? new Set()
    watching.set(id, all.add(run))
    return () => void all.delete(run)
  }, [id])
  return { state, start: () => startInstall(model, id, op) }
}

const awaited = new Set<string>()
export function onceInstalled(id: string, run: () => void): void {
  if (awaited.has(id)) return
  awaited.add(id)
  const stop = installs.subscribe(() => {
    const state = installs.get()[id]
    if (state?.busy || state?.error) return
    stop()
    awaited.delete(id)
    if (state?.done) run()
  })
}

export function useForgetInstalled(): void {
  useEffect(
    () => () => installs.set(Object.fromEntries(Object.entries(installs.get()).filter(([, state]) => !state.done))),
    [],
  )
}

export function useInstallWords(state: Install | undefined): string | undefined {
  const [, look] = useState(0)
  const busy = state?.busy === true
  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => look((n) => n + 1), LOOK_MS)
    return () => clearInterval(timer)
  }, [busy])
  if (state?.done) return t("engineFailure.installed")
  if (!busy) return undefined
  const now = Date.now()
  const quiet = Math.floor((now - (state.heard ?? now)) / MINUTE)
  if (quiet > 0) return t("engineFailure.installQuiet", { count: quiet })
  const long = now - (state.since ?? now)
  if (long >= LONG_MS) return t("engineFailure.installLong", { count: Math.floor(long / MINUTE) })
  return t("engineFailure.installing")
}

export function EngineInstallButtons(props: {
  readonly model: AppModel
  readonly install: EngineInstall
  readonly name: string
  readonly under?: string
  readonly size?: "sm" | "md"
  readonly primary?: boolean
  readonly onOpen?: () => void
}) {
  const { state } = props.install
  const start = () => {
    props.install.start()
    props.onOpen?.()
  }
  const { command, done } = state ?? {}
  if (done) return null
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
  const words = useInstallWords(state)
  if (!state) return null
  if (words)
    return (
      <output className={`${HINT} block max-w-full`} data-engine-installing>
        {words}
      </output>
    )
  if (state.needsNode) return <ErrorLine>{t("engineFailure.needsNode", { engine: name })}</ErrorLine>
  return (
    <ErrorLine className="max-h-24 overflow-y-auto whitespace-pre-wrap">
      {`${t("engineFailure.installFailed", { engine: name })}\n${state.error ?? ""}`}
    </ErrorLine>
  )
}

export function EngineInstallSaid({ install }: { readonly install: EngineInstall }) {
  const { busy, said } = install.state ?? {}
  if (!busy || !said) return null
  return <pre className={BRIEF}>{said.join("\n")}</pre>
}

export function EngineInstallDetails({ install }: { readonly install: EngineInstall }) {
  const [open, setOpen] = useState(false)
  if (!install.state?.busy || !install.state.said) return null
  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-1" data-engine-said>
      <Button variant="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t("engineFailure.installSaid")}
      </Button>
      {open && <EngineInstallSaid install={install} />}
    </div>
  )
}
