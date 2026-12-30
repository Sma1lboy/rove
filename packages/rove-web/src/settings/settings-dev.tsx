import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Group, Row, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { toast } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { type PrefKey, type Prefs, setPref, usePrefs } from "./prefs.ts"
import { ts } from "./settings-copy.ts"
import { VoiceTakes } from "./settings-voice-takes.tsx"

const FLAGS: readonly { key: PrefKey; label: string; hint: string }[] = [
  { key: "remoteProjects", label: "dev.remote", hint: "dev.remoteHint" },
  { key: "dispatcher", label: "dev.dispatcher", hint: "dev.dispatcherHint" },
]

const withoutTerminalRowLabel = (hint: string): string => {
  const rest = hint.replace(/^[^:：.。]{1,40}[:：]\s*/, "")
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

type Pending = "reset" | null

export function DevSection({ client }: { client: BridgeClient }) {
  const { prefs } = usePrefs()
  const [pending, setPending] = useState<Pending>(null)
  const [busy, setBusy] = useState(false)
  const [restarting, setRestarting] = useState(false)

  const restart = async () => {
    if (restarting) return
    setRestarting(true)
    try {
      /* act-ok: 3 button has busy */
      await client.request("daemon.restart")
      toast(ts("restart.done"))
    } catch (err) {
      toast(errorText(err), "error")
    } finally {
      setRestarting(false)
    }
  }

  const confirm = async () => {
    if (!pending) return
    setBusy(true)
    try {
      /* act-ok: 3 confirm has busy */
      await client.request("dev.reset")
      localStorage.removeItem("rove.prefs")
      window.location.reload()
    } catch (err) {
      toast(errorText(err), "error")
    } finally {
      setBusy(false)
    }
  }

  const ask = (kind: "reset", title: string, hint: string, button: string, danger: boolean) => (
    <div>
      <Row settingId={`dev.${kind}`} label={title} hint={hint}>
        <Button onClick={() => setPending(kind)}>{button}</Button>
      </Row>
      {pending === kind && (
        <div className="pb-3">
          <ConfirmInline
            title={ts(`${kind}.title`)}
            body={t("prefs.resetBody")}
            action={button}
            tone={danger ? "danger" : "primary"}
            busy={busy}
            onCancel={() => setPending(null)}
            onConfirm={() => void confirm()}
          />
        </div>
      )}
    </div>
  )

  return (
    <>
      <Group title={ts("dev.experimental")}>
        {FLAGS.map((flag) => (
          <Toggle
            key={flag.key}
            settingId={`dev.${flag.key}`}
            label={ts(flag.label)}
            hint={withoutTerminalRowLabel(ts(flag.hint))}
            checked={prefs[flag.key] as boolean}
            onChange={(next) => void setPref(client, flag.key, next as Prefs[typeof flag.key])}
          />
        ))}
      </Group>
      <Group hint={ts("dev.doctorHint")}>
        <Row settingId="dev.restart" label={ts("dev.restart")} hint={t("prefs.restartHint")}>
          <Button busy={restarting} onClick={() => void restart()}>
            {t("prefs.restartButton")}
          </Button>
        </Row>
        {/* act-ok: 1 button text key, not a request */}
        {ask("reset", ts("dev.reset"), t("prefs.resetHint"), t("prefs.resetButton"), true)}
      </Group>
      <VoiceTakes client={client} />
    </>
  )
}
