import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Group, Row, Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useEffect, useState } from "react"
import type {
  DesktopSnapshotBridge,
  SnapshotCapture,
  SnapshotModifier,
  SnapshotSettings,
  SnapshotState,
} from "../browser/desktop-browser.ts"
import { t } from "../i18n/index.ts"
import { putAttachment } from "../kanban/kanban-attach.ts"
import type { AppModel } from "../model.ts"
import { termFor } from "../terminal/term-control.ts"
import { activeStream, toast } from "../ui.ts"
import { Choice } from "../ui/controls/settings-rows.tsx"

const MODIFIERS: readonly SnapshotModifier[] = ["shift", "control", "option", "command"]

const bridge = (): DesktopSnapshotBridge | null =>
  typeof window !== "undefined" ? (window.roveDesktop?.snapshot ?? null) : null

async function attach(model: AppModel, capture: SnapshotCapture): Promise<void> {
  const files = [new File([new Uint8Array(capture.png)], capture.imageName, { type: "image/png" })]
  if (capture.notes) files.push(new File([capture.notes.markdown], capture.notes.name, { type: "text/markdown" }))
  const stream = activeStream.get()
  const control = stream ? termFor(stream) : undefined
  if (!stream || !control) {
    await navigator.clipboard.write([
      new ClipboardItem({
        "image/png": new Blob([new Uint8Array(capture.png)], { type: "image/png" }),
        ...(capture.notes ? { "text/plain": new Blob([capture.notes.markdown], { type: "text/plain" }) } : {}),
      }),
    ])
    toast(t("snapshot.copied", { app: capture.app }))
    return
  }
  const task = stream.split("::")[0]
  for (const file of files) control.paste(`${await putAttachment(model.client, file, task)} `)
  control.focus()
}

export function useDesktopSnapshot(model: AppModel): void {
  useEffect(() => {
    const snap = bridge()
    if (!snap) return
    const offCaptured = snap.onCaptured((capture) => {
      attach(model, capture).catch((err) => toast(err instanceof Error ? err.message : String(err), "error"))
    })
    const offFailed = snap.onFailed((reason) =>
      toast(t(reason === "screen" ? "snapshot.failedScreen" : "snapshot.failedCapture"), "error"),
    )
    return () => {
      offCaptured()
      offFailed()
    }
  }, [model])
}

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
  const set = (patch: Partial<SnapshotSettings>) => void snap.set(patch).then(setState)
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
