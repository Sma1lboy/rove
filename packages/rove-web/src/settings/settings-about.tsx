import { RELEASE_CHANNELS } from "@sma1lboy/rove-core/release-channels.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { SETTINGS_VALUE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { Group, Row, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { checkForUpdate, updateState, useCatalog, versionLabel } from "../desktop/update-view.tsx"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import { capital } from "../mods/pages-kit.ts"
import { saveToken } from "../relay/auth.ts"
import { signOut } from "../relay/login.ts"
import { openPage } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { closeDialog } from "../ui.ts"
import { Choice } from "../ui/controls/settings-rows.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { SETTINGS_INPUT } from "../ui/pages/settings.ts"
import { type Prefs, setPref, usePrefs } from "./prefs.ts"
import { ts } from "./settings-copy.ts"

type DaemonInfo = { daemonVersion?: string; stale?: boolean }

const fill = (template: string, version: string) => template.replace("{version}", version)

function UpdateRows({ client }: { client: BridgeClient }) {
  const u = useCatalog()
  const state = useStore(updateState)
  const { prefs } = usePrefs()
  const [phase, setPhase] = useState<"idle" | "checking" | "done" | "failed">("idle")
  const run = () => {
    setPhase("checking")
    void checkForUpdate(client, prefs.updateChannel).then((ok) => setPhase(ok ? "done" : "failed"))
  }
  const pick = (next: Prefs["updateChannel"]) => {
    setPhase("idle")
    void setPref(client, "updateChannel", next)
  }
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
        hint={ts("general.updateNotifyHint")}
        checked={prefs.updateNotify}
        onChange={(next) => void setPref(client, "updateNotify", next)}
      />
      <Row settingId="about.updateCheck" label={ts("general.updates")} hint={ts("general.updateCheckHint")}>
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
        <Button disabled={phase === "checking"} onClick={run}>
          {phase === "checking" ? ts("general.updateChecking") : ts("general.updateCheckButton")}
        </Button>
      </Row>
      {result && (
        <Row
          label={<span className={tone}>{result}</span>}
          hint={
            info?.hasUpdate ? (
              <code className="font-mono">rove update</code>
            ) : info?.source && state ? (
              `${u.current} ${versionLabel(state.current, info, u)} · ${u.latest} v${info.latest}`
            ) : undefined
          }
        >
          {phase === "done" && state && info && !info.source && (
            <span className={SETTINGS_VALUE} title={`${u.latest} v${info.latest}`}>
              {`${u.current} v${state.current} · ${u.latest} v${info.latest}`}
            </span>
          )}
        </Row>
      )}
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

function SignInRows({ client }: { client: BridgeClient }) {
  const [status, setStatus] = useState<SignInStatus | undefined>(undefined)
  const [failed, setFailed] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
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
            if (mode === "password" && !status.hasPassword) setAsking(true)
            else void set(mode)
          }}
        />
        {shown === "password" && (
          <Row
            label={t(status.hasPassword ? "settings.about.passwordChange" : "settings.about.passwordSet")}
            hint={
              error ? (
                <span role="alert" className="text-destructive">
                  {error}
                </span>
              ) : (
                t("settings.about.passwordHint", { min: status.minPassword })
              )
            }
          >
            <input
              className={`${SETTINGS_INPUT} w-48`}
              type="password"
              autoComplete="new-password"
              aria-label={t("settings.about.passwordField")}
              placeholder={t("settings.about.passwordField")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !short && void set("password", password)}
            />
            <Button disabled={short} onClick={() => void set("password", password)}>
              {t("settings.about.passwordSave")}
            </Button>
          </Row>
        )}
      </Group>
    </Stale>
  )
}

function BuildRow() {
  const mine = document
    .querySelector<HTMLScriptElement>('script[src*="assets/index-"]')
    ?.src.match(/index-([\w-]+)\.js/)?.[1]
  const [served, setServed] = useState<string | null>(null)
  useEffect(() => {
    void fetch(document.baseURI, { cache: "no-store" })
      .then((res) => res.text())
      .then(
        (html) => setServed(html.match(/assets\/index-([\w-]+)\.js/)?.[1] ?? null),
        () => setServed(null),
      )
  }, [])
  if (!mine) return null
  const old = served !== null && served !== mine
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

export function AboutSection({ client }: { client: BridgeClient }) {
  const host = useStore(client.conn).hello?.host
  const u = useCatalog()
  const check = useStore(updateState)
  const read = useRemembered<DaemonInfo>(client, "daemon.info", undefined)
  const daemon = read.value
  return (
    <>
      <Group title={t("settings.about.groupRove")}>
        {host && <Row label={t("settings.about.computer")} hint={host} />}
        {daemon === undefined && (
          <SectionPending failed={read.failed} error={read.error} rows={1} row="h-16" onRetry={read.reload} />
        )}
        {daemon?.daemonVersion && (
          <Stale stale={read.stale}>
            <Row
              settingId="about.daemon"
              label={t("settings.about.daemon")}
              hint={t(daemon.stale ? "settings.about.daemonStale" : "settings.about.daemonCurrent", {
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
