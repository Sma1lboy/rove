import { type MarketEntry, fetchMarketplace } from "@sma1lboy/rove-client/lib/plugin-market.ts"
import {
  nextEnumValue,
  normalizeNumberInput,
  toggledBooleanValue,
} from "@sma1lboy/rove-client/lib/plugin-settings-core.ts"
import {
  type BuiltInPluginInfo,
  type PluginRowView,
  readPluginRows,
  setPluginEnabled,
  setPluginSetting,
} from "@sma1lboy/rove-client/lib/plugins-core.ts"
import type { SectionId } from "@sma1lboy/rove-client/settings/model.ts"
import { type EngineStatus, detectEngineStatuses } from "@sma1lboy/rove-core/engine/engine-status.ts"
import { withEngineVersions } from "@sma1lboy/rove-core/engine/engine-version.ts"
import { type EngineIntegration, engineIntegrations } from "@sma1lboy/rove-core/engine/integration-status.ts"
import { reloadPluginEngines } from "@sma1lboy/rove-core/engine/plugin-engines.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/error-message.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { useCallback, useEffect, useRef, useState } from "react"
import { BUNDLED_PLUGINS, isBundledPluginInstalled, setBundledPluginInstalled } from "../../../bundled-plugins"
import { type PluginInstallPreview, preparePluginInstall } from "../../../cli/plugin-install"
import { useT } from "../../i18n"
import { registerBundledPlugins } from "../../pages/bundled-pages"
import { loadPluginPages } from "../../pages/load-plugin-pages"
import type { DialogContext } from "../../ui/dialog"
import { DialogConfirm } from "../../ui/dialog-confirm"
import { RenameTaskDialog } from "../rename-task-dialog"
import { type MarketplaceRowView, installedSpecIds, marketplaceRowViews } from "./marketplace-core"

export function useAccountProbes(section: SectionId, vendors: readonly VendorId[]): readonly EngineStatus[] | null {
  const [statuses, setStatuses] = useState<readonly EngineStatus[] | null>(null)
  const key = vendors.join(",")
  useEffect(() => {
    if (section !== "engines" && section !== "autoRouting") return
    let cancelled = false
    void detectEngineStatuses(key ? key.split(",") : []).then(async (s) => {
      if (cancelled) return
      setStatuses(s)
      if (section !== "engines") return
      const versioned = await withEngineVersions(s)
      if (!cancelled) setStatuses(versioned)
    })
    return () => {
      cancelled = true
    }
  }, [section, key])
  return statuses
}

export function useEngineIntegrations(
  section: SectionId,
  vendors: readonly VendorId[],
): { rows: readonly EngineIntegration[] | null; reprobe: () => void } {
  const [rows, setRows] = useState<readonly EngineIntegration[] | null>(null)
  const key = vendors.join(",")
  const read = useCallback((): void => {
    setRows(engineIntegrations(key ? (key.split(",") as VendorId[]) : []))
  }, [key])
  useEffect(() => {
    if (section !== "engines") return
    read()
  }, [section, read])
  return { rows, reprobe: read }
}

export interface PluginSettings {
  readonly rows: readonly PluginRowView[]
  readonly refresh: () => void
  readonly toggle: (id: string) => void
  readonly editSetting: (pluginId: string, key: string) => Promise<void>
}

function builtInPlugins(): BuiltInPluginInfo[] {
  return BUNDLED_PLUGINS.map((plugin) => ({
    id: plugin.id,
    description: plugin.description,
    pages: plugin.pages.length,
    enabled: isBundledPluginInstalled(plugin.id),
  }))
}

export function usePluginSettings(section: SectionId, dialog: DialogContext): PluginSettings {
  const [rows, setRows] = useState<readonly PluginRowView[]>([])
  const t = useT()
  useEffect(() => {
    if (section !== "plugins") return
    setRows(readPluginRows(builtInPlugins()))
  }, [section])

  function store(pluginId: string, key: string, value: string): void {
    try {
      setPluginSetting(pluginId, key, value)
    } catch {}
    setRows(readPluginRows(builtInPlugins()))
  }

  return {
    rows,
    refresh: () => setRows(readPluginRows(builtInPlugins())),
    toggle: (id: string) => {
      const row = rows.find((p) => p.id === id)
      if (!row) return
      const bundled = BUNDLED_PLUGINS.find((plugin) => plugin.id === id)
      if (row.builtIn && bundled) {
        try {
          setBundledPluginInstalled(bundled.id, !row.enabled)
        } catch {}
        registerBundledPlugins()
        setRows(readPluginRows(builtInPlugins()))
        return
      }
      try {
        setPluginEnabled(id, !row.enabled)
      } catch {}
      setRows(readPluginRows(builtInPlugins()))
      void loadPluginPages().then(() => setRows(readPluginRows(builtInPlugins())))
    },
    editSetting: async (pluginId: string, key: string) => {
      const setting = rows.find((p) => p.id === pluginId)?.settings.find((s) => s.key === key)
      if (!setting) return
      if (setting.type === "enum") {
        store(pluginId, key, nextEnumValue(setting.options, setting.value))
        return
      }
      if (setting.type === "boolean") {
        store(pluginId, key, toggledBooleanValue(setting))
        return
      }
      const initial = setting.type === "secret" ? "" : setting.value
      const next = await RenameTaskDialog.show(dialog, initial, {
        dialogTitle: setting.label,
        fieldLabel: key,
        submitLabel: t("settings.action.save"),
        allowEmpty: true,
        placeholder: setting.type === "secret" && setting.value !== "" ? "••••••••" : setting.defaultValue,
      })
      if (next === undefined) return
      if (setting.type !== "number") {
        store(pluginId, key, next.trim())
        return
      }
      const numeric = normalizeNumberInput(next)
      if (numeric === null) {
        await DialogConfirm.show(
          dialog,
          t("settings.plugins.settingInvalidTitle"),
          t("settings.plugins.settingInvalidBody", { label: setting.label }),
          "cancel",
        )
        return
      }
      store(pluginId, key, numeric)
    },
  }
}

export interface MarketplaceSection {
  readonly rows: readonly MarketplaceRowView[]
  readonly loading: boolean
  readonly offline: boolean
  readonly status: string
  readonly install: (ref: string) => Promise<void>
}

export function useMarketplace(section: SectionId, dialog: DialogContext, plugins: PluginSettings): MarketplaceSection {
  const t = useT()
  const [entries, setEntries] = useState<readonly MarketEntry[] | null>(null)
  const [offline, setOffline] = useState(false)
  const [status, setStatus] = useState("")
  const busy = useRef(false)

  useEffect(() => {
    if (section !== "marketplace") return
    let cancelled = false
    setEntries(null)
    void fetchMarketplace().then((result) => {
      if (cancelled) return
      setEntries(result.entries)
      setOffline(result.offline)
    })
    return () => {
      cancelled = true
    }
  }, [section])

  function previewMessage(preview: PluginInstallPreview): string {
    const lines = [`${preview.name} (${preview.id}) v${preview.version}`]
    if (preview.description) lines.push(preview.description)
    lines.push(t("settings.marketplace.previewSource", { source: preview.source }), "")
    if (preview.commands.length === 0) {
      lines.push(t("settings.marketplace.previewNoCommands"))
    } else {
      lines.push(t("settings.marketplace.previewCommands"))
      for (const command of preview.commands) lines.push(`  ${command}`)
    }
    for (const warning of preview.warnings) lines.push(t("settings.marketplace.previewWarning", { warning }))
    lines.push("", t("settings.marketplace.previewTrust"))
    return lines.join("\n")
  }

  return {
    rows: marketplaceRowViews(entries ?? [], plugins.rows),
    loading: entries === null,
    offline,
    status,
    install: async (ref: string) => {
      if (busy.current) return
      const already = installedSpecIds(plugins.rows).get(ref.toLowerCase())
      if (already) {
        setStatus(t("settings.marketplace.alreadyInstalled", { id: already }))
        return
      }
      busy.current = true
      setStatus(t("settings.marketplace.preparing", { ref }))
      try {
        const prepared = await preparePluginInstall(ref)
        const approved = await DialogConfirm.show(
          dialog,
          t("settings.marketplace.confirmTitle", { name: prepared.preview.name }),
          previewMessage(prepared.preview),
          undefined,
          t("settings.marketplace.confirmInstall"),
          { danger: true, size: "medium" },
        )
        if (approved !== true) {
          prepared.discard()
          setStatus(t("settings.marketplace.cancelled"))
          return
        }
        setStatus(t("settings.marketplace.installing", { name: prepared.preview.name }))
        const id = await prepared.commit()
        reloadPluginEngines()
        plugins.refresh()
        setStatus(t("settings.marketplace.installed", { id, version: prepared.preview.version }))
      } catch (err) {
        setStatus(t("settings.marketplace.failed", { error: errorMessage(err) }))
      } finally {
        busy.current = false
      }
    },
  }
}
