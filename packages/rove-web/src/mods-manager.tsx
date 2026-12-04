import { useState } from "react"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { useStore } from "./store.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { INPUT } from "./ui/text.ts"

export function ModsManager({ model }: { model: AppModel }) {
  useLocale()
  const mods = useStore(model.modPlugins)
  const [spec, setSpec] = useState("")
  const [busy, setBusy] = useState(false)

  const run = (op: string, params: Record<string, unknown>): Promise<unknown> => {
    setBusy(true)
    return model.client
      .request(op, params)
      .then(() => model.refreshMods())
      .catch((err: unknown) => {
        toast(t("mods.manage.failed", { detail: err instanceof Error ? err.message : String(err) }), "error")
      })
      .finally(() => setBusy(false))
  }

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const value = spec.trim()
          if (!value) return
          run("plugin.install", { spec: value }).then(() => setSpec(""))
        }}
      >
        <input
          className={INPUT}
          value={spec}
          spellCheck={false}
          placeholder={t("mods.manage.installPlaceholder")}
          onChange={(e) => setSpec(e.target.value)}
          disabled={busy}
        />
        <Button type="submit" variant="filled" disabled={busy}>
          {busy ? t("mods.manage.installing") : t("mods.manage.install")}
        </Button>
      </form>
      {mods.length === 0 && <p>{t("mods.manage.empty")}</p>}
      {mods.map((mod) => (
        <div key={mod.id}>
          <span>{mod.id}</span>
          <Button
            variant="action"
            disabled={busy}
            onClick={() => run("plugin.setEnabled", { id: mod.id, enabled: !mod.enabled })}
          >
            {mod.enabled ? t("mods.manage.on") : t("mods.manage.off")}
          </Button>
          <Button variant="actionDanger" disabled={busy} onClick={() => run("plugin.uninstall", { id: mod.id })}>
            {t("mods.manage.uninstall")}
          </Button>
        </div>
      ))}
    </div>
  )
}
