import { type EngineHealthTone, engineHealth } from "@sma1lboy/rove-core/engine/routing/engine-health.ts"
import { INPUT_FRAME } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { FACT_TERM, factClass } from "@sma1lboy/rove-ui/facts.tsx"
import { type ReactNode, useState } from "react"
import {
  type EngineInstall,
  EngineInstallNote,
  EngineInstallSaid,
  useInstallWords,
} from "../engine-pick/engine-install.tsx"
import { t } from "../i18n/index.ts"
import {
  ENG_ACTIONS,
  ENG_COMMAND_FORM,
  ENG_FACTS_RULED,
  ENG_FACT_COMMAND,
  ENG_FACT_PATH,
  ENG_RENAME_INPUT,
  type EngTone,
  engDotClass,
  engStatusClass,
} from "../ui/pages/settings.ts"
import { ts } from "./settings-copy.ts"

export interface EngineSetting {
  readonly id: string
  readonly name: string
  readonly custom: boolean
  readonly enabled: boolean
  readonly isDefault: boolean
  readonly canBeDefault: boolean
  readonly binary: string
  readonly command?: string
  readonly customized: boolean
  readonly renamedFrom?: string | null
  readonly protocol?: string | null
  readonly binaryFound: boolean | null
  readonly install?: string | null
  readonly binaryPath?: string | null
  readonly login: "yes" | "no" | "unknown"
  readonly hooks: "installed" | "outdated" | "not-installed" | "unsupported"
  readonly markers: boolean
  readonly screen: boolean
  readonly configIssue?: string
  readonly skill: "installed" | "outdated" | "not-installed" | "unsupported"
  readonly profilable?: boolean
  readonly profiles?: readonly { readonly name: string; readonly description: string }[]
}

export type Run = (op: string, args?: Record<string, unknown>, onDone?: () => void) => Promise<unknown>

export function health(e: EngineSetting) {
  return engineHealth({
    binaryFound: e.binaryFound,
    login: e.login,
    hooks: e.hooks,
    configIssue: e.configIssue,
    commandChosen: e.custom || e.customized,
  })
}

export const installable = (e: EngineSetting): boolean =>
  e.binaryFound === false && !!e.install && !e.custom && !e.customized

export const TONE: Record<EngineHealthTone, EngTone> = {
  ready: "ready",
  attention: "attention",
  error: "error",
  absent: "absent",
  unknown: "absent",
}

function installedKey(e: EngineSetting): string {
  if (e.binaryFound !== true || e.configIssue) return "installed"
  if (e.login === "no") return "installedSignIn"
  if (e.hooks === "unsupported") return "installed"
  return e.hooks === "installed" ? "installedReady" : "installedConnect"
}

export function EngineStatus({
  engine: e,
  install,
  children,
}: { engine: EngineSetting; install: EngineInstall; children?: ReactNode }) {
  const words = useInstallWords(install.state)
  const { key, tone } = health(e)
  return (
    <>
      <span className={engStatusClass(TONE[tone])}>
        <span className={engDotClass(TONE[tone])} aria-hidden="true" />
        {words ? (
          <output data-engine-installing>{install.state?.done ? t(`engineFailure.${installedKey(e)}`) : words}</output>
        ) : (
          ts(key.slice("settings.".length))
        )}
        {children}
      </span>
      {!words && <EngineInstallNote install={install} name={e.name} />}
    </>
  )
}

function hooksSentence(e: EngineSetting): string {
  if (e.configIssue) return ts("engines.detail.hooksBlockedHere", { reason: e.configIssue })
  switch (e.hooks) {
    case "outdated":
      return ts("engines.detail.hooksOutdated")
    case "not-installed":
      return e.binaryFound === false ? ts("engines.detail.hooksAwaitEngine") : ts("engines.detail.hooksMissing")
    default:
      return ts("engines.detail.hooksUnsupported")
  }
}

export function EngineFacts({
  engine: e,
  install,
  command,
  children,
}: { engine: EngineSetting; install: EngineInstall; command?: ReactNode; children?: ReactNode }) {
  const signIn =
    e.login === "yes"
      ? ts("engines.detail.signedIn")
      : e.login === "no"
        ? ts("engines.detail.signedOut")
        : ts("engines.detail.signInUnknown")
  const hooksOff = e.hooks === "unsupported" || (e.hooks === "not-installed" && e.binaryFound === false)
  return (
    <dl className={ENG_FACTS_RULED}>
      {install.state?.busy && install.state.said ? (
        <>
          <dt className={FACT_TERM}>{ts("engines.install")}</dt>
          <dd className={factClass(false)}>
            <EngineInstallSaid install={install} />
          </dd>
        </>
      ) : null}
      <dt className={FACT_TERM}>{ts("engines.detail.program")}</dt>
      {e.binaryFound === true ? (
        <dd className={`${factClass(false)} ${ENG_FACT_PATH}`}>{e.binaryPath ?? e.binary}</dd>
      ) : (
        <dd className={factClass(e.binaryFound === false, true)}>
          {ts(e.binaryFound === false ? "engines.detail.programMissing" : "engines.detail.programUnknown", {
            binary: e.binary,
          })}
        </dd>
      )}
      {e.command === undefined ? null : (
        <>
          <dt className={FACT_TERM}>{ts("engines.detail.command")}</dt>
          <dd className={`${factClass(false)} ${ENG_FACT_COMMAND}`}>
            {command ?? <span className={ENG_FACT_PATH}>{e.command}</span>}
          </dd>
        </>
      )}
      <dt className={FACT_TERM}>{ts("engines.detail.signIn")}</dt>
      <dd className={factClass(e.login === "no", e.login === "unknown")}>{signIn}</dd>
      {e.hooks !== "installed" || e.configIssue ? (
        <>
          <dt className={FACT_TERM}>{ts("engines.detail.reporting")}</dt>
          <dd className={factClass(!hooksOff || Boolean(e.configIssue), true)}>{hooksSentence(e)}</dd>
        </>
      ) : null}
      {e.skill === "outdated" || e.skill === "not-installed" ? (
        <>
          <dt className={FACT_TERM}>{ts("engines.detail.skill")}</dt>
          <dd className={factClass(true)}>
            {ts(e.skill === "outdated" ? "engines.detail.skillOutdated" : "engines.detail.skillMissing")}
          </dd>
        </>
      ) : null}
      {e.custom ? (
        <>
          <dt className={FACT_TERM}>{ts("engines.detail.adapter")}</dt>
          <dd className={factClass(false)}>
            {e.protocol
              ? ts("engines.detail.adapterDeclared", { protocol: e.protocol })
              : ts("engines.detail.adapterGeneric")}
          </dd>
        </>
      ) : null}
      {children}
    </dl>
  )
}

export function EngineRename(props: {
  name: string
  label?: string
  placeholder?: string
  mono?: boolean
  busy?: boolean
  onSave: (name: string) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(props.name)
  const commit = () => {
    if (props.busy) return
    if (name.trim() === props.name.trim()) return props.onCancel()
    props.onSave(name)
  }
  return (
    <form
      className={props.mono ? ENG_COMMAND_FORM : ENG_ACTIONS}
      onSubmit={(ev) => {
        ev.preventDefault()
        commit()
      }}
    >
      <input
        className={`${INPUT_FRAME} w-full ${ENG_RENAME_INPUT} ${props.mono ? ENG_FACT_PATH : ""}`}
        // biome-ignore lint/a11y/noAutofocus: the rename field just opened
        autoFocus
        value={name}
        readOnly={props.busy}
        aria-busy={props.busy}
        aria-label={props.label ?? t("settings.engines.rename")}
        placeholder={props.placeholder ?? t("settings.engines.namePlaceholder")}
        onChange={(ev) => setName(ev.target.value)}
        onBlur={(ev) => {
          if (ev.target.ownerDocument?.activeElement !== ev.target) commit()
        }}
        onKeyDown={(ev) => {
          if (ev.nativeEvent.isComposing || ev.keyCode === 229) return
          if (ev.key === "Escape") {
            ev.preventDefault()
            ev.stopPropagation()
            ev.nativeEvent.stopImmediatePropagation()
            props.onCancel()
          }
        }}
      />
    </form>
  )
}
