import { Group, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { allowDesktopNotices, chime } from "../inbox/notify.ts"
import type { AppModel } from "../model.ts"
import { disablePush, enablePush, pushNow, pushState } from "../relay/web-push.ts"
import { useStore } from "../store.ts"
import { Choice } from "../ui/controls/settings-rows.tsx"
import { type PrefKey, type Prefs, choicesOf, prefsStore, setPref, usePrefs } from "./prefs.ts"
import { ts } from "./settings-copy.ts"

function PushToggle({ client }: { client: BridgeClient }) {
  const state = useStore(pushNow)
  const [failed, setFailed] = useState<string | null>(null)
  useEffect(() => {
    pushState(client).then(pushNow.set, () => pushNow.set("off"))
  }, [client])
  const flip = (next: boolean) => {
    setFailed(null)
    ;(next ? enablePush(client) : disablePush(client)).then(pushNow.set, (err: unknown) =>
      setFailed(err instanceof Error ? err.message : String(err)),
    )
  }
  const hint = failed
    ? t("prefs.pushFailed", { error: failed })
    : state === "unsupported"
      ? t("prefs.pushUnsupported")
      : state === "blocked"
        ? t("prefs.pushBlocked")
        : t("prefs.pushHint")
  return (
    <Toggle
      settingId="notifications.push"
      label={t("prefs.push")}
      hint={hint}
      checked={state === "on"}
      disabled={state === null || state === "unsupported" || state === "blocked"}
      onChange={flip}
    />
  )
}

export function NotificationsSection({ model }: { model: AppModel }) {
  const { client } = model
  const state = usePrefs()
  const { prefs } = state
  const set = <K extends PrefKey>(key: K, value: Prefs[K]) => void setPref(client, key, value)
  return (
    <Group>
      <Toggle
        settingId="notifications.toast"
        label={ts("general.toast")}
        checked={prefs.toast}
        onChange={(next) => set("toast", next)}
      />
      <Toggle
        settingId="notifications.sound"
        label={ts("general.sound")}
        hint={t("prefs.soundHint")}
        checked={prefs.sound}
        onChange={(next) => {
          if (next) allowDesktopNotices()
          set("sound", next)
        }}
      />
      <Choice
        settingId="notifications.soundVolume"
        label={t("settings.notifications.volume")}
        value={prefs.soundVolume}
        picks={(choicesOf(state, "soundVolume") as number[]).map((value) => ({
          value,
          label: `${Math.round(value * 100)}%`,
        }))}
        onPick={(next) => {
          if (prefsStore.get().prefs.sound) chime(next)
          set("soundVolume", next)
        }}
      />
      <Toggle
        settingId="notifications.crossTask"
        label={ts("general.crossTask")}
        hint={ts("general.crossTaskHint")}
        checked={prefs.crossTask}
        onChange={(next) => set("crossTask", next)}
      />
      <Toggle
        settingId="notifications.finishedAlerts"
        label={ts("general.finishedAlerts")}
        hint={ts("general.finishedAlertsHint")}
        checked={prefs.finishedAlerts}
        onChange={(next) => set("finishedAlerts", next)}
      />
      <PushToggle client={client} />
    </Group>
  )
}
