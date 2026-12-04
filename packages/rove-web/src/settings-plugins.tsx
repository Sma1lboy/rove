import { IconTrash } from "@tabler/icons-react"
import { type FormEvent, useEffect, useState } from "react"
import { ConfirmDialog, errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { Group, Row, SectionPending, useSectionReply } from "./settings-rows.tsx"
import { useStore } from "./store.ts"
import { type PageId, dialog, page, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { MOD_INSTALL } from "./ui/mods.ts"
import { SETTINGS_STATUS } from "./ui/settings.ts"
import { Switch } from "./ui/switch.tsx"
import { INPUT } from "./ui/text.ts"

export interface PluginRow {
  readonly id: string
  readonly name?: string
  readonly description?: string
  readonly icon?: string
  readonly declares?: unknown
  readonly version?: string
  readonly enabled: boolean
  readonly linked?: boolean
  readonly platformOk?: boolean
}

export interface ModRow {
  readonly id: string
  readonly name: string
  readonly description: string
}

const MOD_PAGE: Readonly<Record<string, PageId>> = { kanban: "kanban", issues: "issues" }

export function useBuiltinMods(model: AppModel) {
  const installed = useStore(model.installedMods)
  const { value, failed, reload } = useSectionReply<{ mods: ModRow[] }>(model.client, "builtinMods.list")
  useEffect(() => {
    void model.refreshMods()
  }, [model])
  const flip = (mod: ModRow) => {
    const next = !installed.has(mod.id)
    void model.client
      .request("builtinMod.setInstalled", { id: mod.id, installed: next })
      .then(() => {
        if (!next && page.get() === MOD_PAGE[mod.id]) page.set(null)
        return model.refreshMods()
      })
      .catch((e) => toast(errorText(e), "error"))
  }
  return { mods: value?.mods, installed, failed, reload, flip }
}

function BuiltinMods({ model }: { model: AppModel }) {
  const { mods, installed, failed, reload, flip } = useBuiltinMods(model)
  if (!mods)
    return failed === null ? null : (
      <Group title={t("settings.plugins.builtIn")}>
        <SectionPending failed={failed} onRetry={reload} />
      </Group>
    )
  if (mods.length === 0) return null
  return (
    <Group settingId="plugins.builtIn" title={t("settings.plugins.builtIn")} hint={t("settings.plugins.builtInHint")}>
      {mods.map((mod) => (
        <Row key={mod.id} label={mod.name} hint={mod.description} inline>
          <Switch
            on={installed.has(mod.id)}
            aria-label={t("settings.plugins.turnOn", { name: mod.name })}
            onClick={() => flip(mod)}
          />
        </Row>
      ))}
    </Group>
  )
}

export function askInstall(model: AppModel, spec: string, onDone: () => void): void {
  dialog.set(
    <ConfirmDialog
      title={t("mods.manage.installTitle", { spec })}
      body={t("mods.manage.installBody")}
      confirmLabel={t("mods.manage.install")}
      onConfirm={async () => {
        await model.client.request("plugin.install", { spec })
        onDone()
      }}
    />,
  )
}

export function InstallForm({ model, onDone }: { model: AppModel; onDone: () => void }) {
  const [spec, setSpec] = useState("")
  const ask = (e: FormEvent) => {
    e.preventDefault()
    const value = spec.trim()
    if (!value) return
    askInstall(model, value, () => {
      setSpec("")
      onDone()
    })
  }
  return (
    <form className={MOD_INSTALL} onSubmit={ask}>
      <input
        className={INPUT}
        value={spec}
        spellCheck={false}
        autoCapitalize="off"
        aria-label={t("mods.manage.installLabel")}
        placeholder="owner/repo"
        onChange={(e) => setSpec(e.target.value)}
      />
      <Button type="submit" variant="action" disabled={!spec.trim()}>
        {t("mods.manage.install")}
      </Button>
    </form>
  )
}

export function setPluginEnabled(model: AppModel, p: PluginRow, onDone: () => void): void {
  void model.client
    .request("plugin.setEnabled", { id: p.id, enabled: !p.enabled })
    .then(onDone)
    .catch((e) => toast(errorText(e), "error"))
}

export function askRemove(model: AppModel, p: PluginRow, onDone: () => void): void {
  dialog.set(
    <ConfirmDialog
      title={t("mods.manage.removeTitle", { name: p.name ?? p.id })}
      body={t(p.linked ? "mods.manage.removeLinked" : "mods.manage.removeInstalled")}
      confirmLabel={t("mods.manage.remove")}
      onConfirm={async () => {
        await model.client.request("plugin.remove", { id: p.id })
        onDone()
      }}
    />,
  )
}

export function PluginsSection({ model }: { model: AppModel }) {
  const { client } = model
  const { value, failed, reload: load } = useSectionReply<{ plugins: PluginRow[] }>(client, "plugins.list")
  const plugins = value?.plugins
  return (
    <>
      <BuiltinMods model={model} />
      <Group settingId="plugins.registered" title={t("settings.plugins.registered")}>
        {!plugins ? (
          <SectionPending failed={failed} onRetry={load} />
        ) : (
          <>
            {plugins.length === 0 && <p className={SETTINGS_STATUS}>{t("settings.plugins.empty")}</p>}
            {plugins.map((p) => (
              <Row
                key={p.id}
                label={p.name ?? p.id}
                hint={[
                  p.id,
                  p.version,
                  p.linked ? t("settings.plugins.linked") : null,
                  p.platformOk === false ? t("settings.plugins.unsupportedPlatform") : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
                inline
              >
                <Button
                  variant="icon"
                  aria-label={t("mods.manage.removeTitle", { name: p.name ?? p.id })}
                  onClick={() => askRemove(model, p, load)}
                >
                  <IconTrash aria-hidden="true" />
                </Button>
                <Switch on={p.enabled} aria-label={p.name ?? p.id} onClick={() => setPluginEnabled(model, p, load)} />
              </Row>
            ))}
            <Row label={t("mods.manage.installLabel")} hint={t("mods.manage.installHint")}>
              <InstallForm model={model} onDone={load} />
            </Row>
          </>
        )}
      </Group>
    </>
  )
}
