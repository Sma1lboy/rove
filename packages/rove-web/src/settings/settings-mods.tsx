import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { type FormEvent, useEffect } from "react"
import { t } from "../i18n/index.ts"
import { requestRemembered, useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { dialog, page, toast } from "../ui.ts"
import { ConfirmDialog, DialogActions, DialogShell, useSubmit } from "../ui/controls/dialogs.tsx"
import { MOD_INSTALL } from "../ui/pages/mods.ts"

export interface ModRow {
  readonly id: string
  readonly name?: string
  readonly description?: string
  readonly icon?: string
  readonly declares?: { readonly widgets?: number } | null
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
    return model.client
      .request("builtinMod.setInstalled", { id: mod.id, installed: next }) // act-ok: 1 builtin switch holds the pick
      .then(() => {
        if (!next && page.get() === mod.id) page.set(null)
        return model.refreshMods()
      })
      .catch((e) => {
        toast(errorText(e), "error")
        throw e
      })
  }
  return { mods: value?.mods, installed, failed, reload, flip }
}

export function manifestUrl(spec: string): string | null {
  const [owner, repo, ...folder] = spec.split("/")
  if (!owner || !repo || folder.includes("")) return null
  return `https://github.com/${[owner, repo, "blob", "HEAD", ...folder, "rove-mod.toml"].map(encodeURIComponent).join("/")}`
}

function InstallDialog({ model, spec, onDone }: { model: AppModel; spec: string; onDone: () => void }) {
  const { busy, error, submit } = useSubmit()
  const manifest = manifestUrl(spec)
  return (
    <DialogShell title={t("mods.manage.installTitle", { spec })}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (busy) return
          void submit(async () => {
            await model.client.request("plugin.install", { spec })
            onDone()
          })
        }}
      >
        <p className="text-muted-foreground">{t("mods.manage.installBody")}</p>
        {manifest && (
          <a className="self-start text-primary hover:underline" href={manifest} target="_blank" rel="noreferrer">
            {t("mods.manage.readManifest")}
          </a>
        )}
        <ErrorLine>{error}</ErrorLine>
        <DialogActions busy={busy} submitLabel={t("mods.manage.install")} />
      </form>
    </DialogShell>
  )
}

export function askInstall(model: AppModel, spec: string, onDone: () => void): void {
  dialog.set(<InstallDialog model={model} spec={spec} onDone={onDone} />)
}

export function InstallForm(props: {
  model: AppModel
  spec: string
  onSpec: (spec: string) => void
  onAsk?: () => void
  onDone: () => void
}) {
  const { model, spec, onSpec } = props
  const ask = (e: FormEvent) => {
    e.preventDefault()
    const value = spec.trim()
    if (!value) return
    props.onAsk?.()
    askInstall(model, value, () => {
      onSpec("")
      props.onDone()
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
        onChange={(e) => onSpec(e.target.value)}
      />
      <Button type="submit" disabled={!spec.trim()}>
        {t("mods.manage.install")}
      </Button>
    </form>
  )
}

export function setModEnabled(model: AppModel, p: ModRow, onDone: () => void, enabled = !p.enabled): Promise<void> {
  return model.client
    .request("plugin.setEnabled", { id: p.id, enabled }) // act-ok: 1 mod switch holds the pick
    .then(() => requestRemembered(model.client, "plugins.list"))
    .then(onDone)
    .catch((e) => {
      toast(errorText(e), "error")
      throw e
    })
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
