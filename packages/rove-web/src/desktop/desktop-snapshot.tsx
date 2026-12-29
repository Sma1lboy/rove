import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Group, Row, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useEffect, useState } from "react"
import type {
  DesktopSnapshotBridge,
  SnapshotModifier,
  SnapshotSettings,
  SnapshotState,
} from "../browser/desktop-browser.ts"
import { t } from "../i18n/index.ts"
import { toast } from "../ui.ts"
import { Choice } from "../ui/controls/settings-rows.tsx"

const MODIFIERS: readonly SnapshotModifier[] = ["shift", "control", "option", "command"]

const bridge = (): DesktopSnapshotBridge | null =>
  typeof window !== "undefined" ? (window.roveDesktop?.snapshot ?? null) : null

export function SnapshotGroup() {
  const snap = bridge()
  const [state, setState] = useState<SnapshotState | null>(null)
  useEffect(() => {
    if (!snap) return
    void snap.get().then(setState)
    const refresh = () => void snap.get().then(setState)
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [snap])
  if (!snap || !state?.available) return null
  const { settings, permissions } = state
  const set = (patch: Partial<SnapshotSettings>) =>
    snap.set(patch).then(setState, (err) => {
      toast(errorText(err), "error")
      throw err
    })
  const key = t(`snapshot.key_${settings.modifier}`)
  const permission = (pane: "screen" | "accessibility", granted: boolean) => (
    <Row label={t(`snapshot.${pane}`)} hint={t(`snapshot.${pane}Note`)} settingId={`snapshot.${pane}`}>
      {granted ? (
        <span>{t("snapshot.granted")}</span>
      ) : (
        <Button onClick={() => void snap.openPrivacy(pane)}>{t("snapshot.openSettings")}</Button>
      )}
    </Row>
  )
  return (
    <Group title={t("snapshot.group")} hint={t("snapshot.groupHint")}>
      <Toggle
        settingId="snapshot.enabled"
        label={t("snapshot.enabled")}
        hint={t("snapshot.enabledNote", { key })}
        checked={settings.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      {settings.enabled && (
        <>
          <Choice<SnapshotModifier>
            settingId="snapshot.modifier"
            label={t("snapshot.modifier")}
            hint={t("snapshot.modifierNote")}
            value={settings.modifier}
            picks={MODIFIERS.map((value) => ({ value, label: t(`snapshot.key_${value}`) }))}
            onPick={(modifier) => set({ modifier })}
          />
          <Toggle
            settingId="snapshot.includeText"
            label={t("snapshot.includeText")}
            hint={t("snapshot.includeTextNote")}
            checked={settings.includeText}
            onChange={(includeText) => set({ includeText })}
          />
          <Toggle
            settingId="snapshot.sound"
            label={t("snapshot.sound")}
            checked={settings.sound}
            onChange={(sound) => set({ sound })}
          />
          {permission("screen", permissions.screen === "granted")}
          {settings.includeText && permission("accessibility", permissions.accessibility)}
        </>
      )}
    </Group>
  )
}
