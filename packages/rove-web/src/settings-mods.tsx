import { type FormEvent, useEffect, useState } from "react"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { useRemembered } from "./remembered.ts"
import { useStore } from "./store.ts"
import { type PageId, dialog, page, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { ConfirmDialog, errorText } from "./ui/dialogs.tsx"
import { MOD_INSTALL } from "./ui/mods.ts"
import { INPUT } from "./ui/text.ts"

export interface ModRow {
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

export interface BuiltinModRow {
  readonly id: string
  readonly name: string
  readonly description: string
}

const MOD_PAGE: Readonly<Record<string, PageId>> = { kanban: "kanban", issues: "issues" }

export function useBuiltinMods(model: AppModel) {
  const installed = useStore(model.installedMods)
  const { value, failed, reload } = useRemembered<{ mods: BuiltinModRow[] }>(
    model.client,
    "builtinMods.list",
    undefined,
  )
  useEffect(() => {
    void model.refreshMods()
  }, [model])
  const flip = (mod: BuiltinModRow) => {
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

export function setModEnabled(model: AppModel, p: ModRow, onDone: () => void): void {
  void model.client
    .request("plugin.setEnabled", { id: p.id, enabled: !p.enabled })
    .then(onDone)
    .catch((e) => toast(errorText(e), "error"))
}

export function askRemove(model: AppModel, p: ModRow, onDone: () => void): void {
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
