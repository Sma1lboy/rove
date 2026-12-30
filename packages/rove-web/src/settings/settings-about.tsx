import { RELEASE_CHANNELS } from "@sma1lboy/rove-core/release-channels.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { SETTINGS_VALUE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { Group, Row, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useCallback, useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { checkForUpdate, updateState, useCatalog, versionLabel } from "../desktop/update-view.tsx"
import { ownBuild, readServedBuild } from "../desktop/version-reload.ts"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import { capital } from "../mods/pages-kit.ts"
import { saveToken } from "../relay/auth.ts"
import { alreadyNear } from "../relay/direct/find-direct.ts"
import { signOut } from "../relay/login.ts"
import { bridgeFetch, relayed } from "../relay/relay-transport.ts"
import { openPage } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { closeDialog } from "../ui.ts"
import { Choice } from "../ui/controls/settings-rows.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"

import { type Prefs, setPref, usePrefs } from "./prefs.ts"
import { ts } from "./settings-copy.ts"

type DaemonInfo = { daemonVersion?: string; bridgeVersion?: string; stale?: boolean }

const fill = (template: string, version: string) => template.replace("{version}", version)

function UpdateRows({ client }: { client: BridgeClient }) {
  const u = useCatalog()
  const state = useStore(updateState)
  const { prefs } = usePrefs()
  const [phase, setPhase] = useState<"checking" | "done" | "failed">("checking")
  const run = useCallback(() => {
    setPhase("checking")
    void checkForUpdate(client, prefs.updateChannel).then((ok) => setPhase(ok ? "done" : "failed"))
  }, [client, prefs.updateChannel])
  useEffect(() => run(), [run])
  const pick = (next: Prefs["updateChannel"]) => void setPref(client, "updateChannel", next)
  const info = state?.info ?? null
  const unknown = phase === "failed" || (phase === "done" && info === null)
  const result =
    phase === "done" && state && info
      ? info.hasUpdate
        ? fill(u.available, info.latest)
        : info.source
          ? u.sourceNote
          : u.upToDate
      : unknown
        ? u.latestUnknown
        : undefined
  const tone = unknown || info?.source ? "text-muted-foreground" : info?.hasUpdate ? "text-warning" : "text-success"
  return (
    <>
      <Choice
        settingId="about.updateChannel"
        label={ts("general.updateChannelTitle")}
        hint={ts("general.updatesHint")}
        value={prefs.updateChannel}
        picks={RELEASE_CHANNELS.map((value) => ({ value, label: capital(ts(`general.updateChannelName.${value}`)) }))}
        onPick={pick}
      />
      <Toggle
        settingId="about.updateNotify"
        label={ts("general.updateNotify")}
        checked={prefs.updateNotify}
        onChange={(next) => void setPref(client, "updateNotify", next)}
      />
      <Row
        settingId="about.updateCheck"
        label={ts("general.updates")}
        hint={
          result ? (
            <>
              <span className={tone}>{result}</span>
              {info?.hasUpdate ? (
                <>
                  {" · "}
                  <code className="font-mono">rove update</code>
                </>
              ) : info?.source && state ? (
                ` · ${u.current} ${versionLabel(state.current, info, u)} · ${u.latest} v${info.latest}`
              ) : null}
            </>
          ) : undefined
        }
      >
        {phase === "checking" && <Dots />}
        {phase === "done" && state && info && !info.source && !info.hasUpdate && (
          <span className={SETTINGS_VALUE} title={`${u.latest} v${info.latest}`}>
            {`${u.current} v${state.current} · ${u.latest} v${info.latest}`}
          </span>
        )}
        {phase === "done" && info?.hasUpdate && (
          <Button
            onClick={() => {
              closeDialog()
              openPage("update")
            }}
          >
            {ts("general.updateOpenPage")}
          </Button>
        )}
        {unknown && <Button onClick={run}>{ts("general.updateCheckButton")}</Button>}
      </Row>
    </>
  )
}

type SignInMode = "open" | "password" | "token"
interface SignInStatus {
  readonly mode: SignInMode
  readonly modes: readonly SignInMode[]
  readonly hasPassword: boolean
  readonly minPassword: number
}

function DirectRow({ client }: { client: BridgeClient }) {
  const { prefs, info } = usePrefs()
  const asks = info.directAsks ? ` ${t("settings.about.directAsks")}` : ""
  return (
    <Toggle
      settingId="about.direct"
      label={t("settings.about.direct")}
      hint={t("settings.about.directHint") + asks}
      checked={prefs.directLink}
      onChange={(next) => void setPref(client, "directLink", next)}
    />
  )
}

function SignInRows({ client }: { client: BridgeClient }) {
  const [status, setStatus] = useState<SignInStatus | undefined>(undefined)
  const [failed, setFailed] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const read = () => {
    setFailed(null)
    return client
      .request<SignInStatus>("auth.status")
      .then(setStatus, (err: unknown) => setFailed(err instanceof Error ? err.message : String(err)))
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once per client
  useEffect(() => void read(), [client])
  if (!status)
    return <SectionPending failed={failed !== null} error={failed ?? ""} rows={3} onRetry={() => void read()} />
  const set = async (mode: SignInMode, withPassword?: string): Promise<void> => {
    setError(null)
    try {
      const args = withPassword === undefined ? { mode } : { mode, password: withPassword }
      const { token } = await client.request<{ token?: string }>("auth.setMode", args)
      if (token) {
        saveToken(token)
        window.location.reload()
        return
      }
      setAsking(false)
      setPassword("")
      await read()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      throw err
    }
  }
  const savePassword = async () => {
    if (saving) return
    setSaving(true)
    try {
      await set("password", password).catch(() => {})
    } finally {
      setSaving(false)
    }
  }
  const shown = asking ? "password" : status.mode
  const short = password.length < status.minPassword
  return (
    <Stale stale={false}>
      <Group title={t("settings.about.access")}>
        <Choice
          settingId="about.signIn"
          label={t("settings.about.signIn")}
          hint={t(`settings.about.signInHint.${shown}`)}
          value={shown}
          picks={status.modes.map((value) => ({ value, label: t(`settings.about.signInMode.${value}`) }))}
          onPick={(mode) => {
            if (mode === "password" && !status.hasPassword) {
              setAsking(true)
              return
            }
            return set(mode)
          }}
        />
        {shown === "password" && (
          <Row
            label={t(status.hasPassword ? "settings.about.passwordChange" : "settings.about.passwordSet")}
            hint={
              error ? (
                <ErrorLine as="span">{error}</ErrorLine>
              ) : (
                t("settings.about.passwordHint", { min: status.minPassword })
              )
            }
          >
            <input
              className={`${INPUT} max-w-48`}
              type="password"
              autoComplete="new-password"
              aria-label={t("settings.about.passwordField")}
              placeholder={t("settings.about.passwordField")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || short || saving) return
                void savePassword()
              }}
            />
            <Button busy={saving} disabled={short} onClick={() => void savePassword()}>
              {t("settings.about.passwordSave")}
            </Button>
          </Row>
        )}
        <DirectRow client={client} />
      </Group>
    </Stale>
  )
}

function BuildRow() {
  const mine = ownBuild
  const [served, setServed] = useState<string | null>(null)
  useEffect(() => {
    void readServedBuild((path) => bridgeFetch(path, { cache: "no-store" })).then(setServed)
  }, [])
  if (!mine || served === null) return null
  const old = served !== mine
  return (
    <Row
      settingId="about.build"
      label={t("settings.about.build")}
      hint={t(old ? "settings.about.buildOld" : "settings.about.buildCurrent", { build: mine })}
    >
      {old && <Button onClick={() => window.location.reload()}>{t("settings.about.buildReload")}</Button>}
    </Row>
  )
}

const daemonHint = ({ stale, daemonVersion, bridgeVersion }: DaemonInfo) => {
  if (stale) return "settings.about.daemonStale"
  return daemonVersion === bridgeVersion ? "settings.about.daemonCurrent" : "settings.about.daemonOther"
}

export function AboutSection({ client }: { client: BridgeClient }) {
  const { hello, direct } = useStore(client.conn)
  const host = hello?.host
  const far = !relayed && !alreadyNear(window.location.hostname)
  const u = useCatalog()
  const check = useStore(updateState)
  const read = useRemembered<DaemonInfo>(client, "daemon.info", undefined)
  const daemon = read.value
  return (
    <>
      <Group title={t("settings.about.groupRove")}>
        {host && (
          <Row
            label={t("settings.about.computer")}
            hint={far ? t(direct ? "settings.about.viaDirect" : "settings.about.viaAddress", { host }) : host}
          />
        )}
        {daemon === undefined && (
          <SectionPending failed={read.failed} error={read.error} rows={1} row="h-16" onRetry={read.reload} />
        )}
        {daemon?.daemonVersion && (
          <Stale stale={read.stale}>
            <Row
              settingId="about.daemon"
              label={t("settings.about.daemon")}
              hint={t(daemonHint(daemon), {
                page: daemon.bridgeVersion ?? "",
                version:
                  daemon.daemonVersion === check?.current
                    ? versionLabel(check.current, check.info, u).slice(1)
                    : daemon.daemonVersion,
              })}
            />
          </Stale>
        )}
        <UpdateRows client={client} />
      </Group>
      <SignInRows client={client} />
      <Group title={t("settings.about.browser")}>
        <BuildRow />
        <Row settingId="about.signOut" label={t("settings.about.signOut")} hint={t("settings.about.browserHint")}>
          <Button onClick={() => void signOut().then(() => window.location.reload())}>
            {t("settings.about.signOut")}
          </Button>
        </Row>
      </Group>
    </>
  )
}
