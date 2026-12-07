import { installedEngineIds } from "@sma1lboy/rove-core/engine/account-detect.ts"
import { ENGINE_PROTOCOLS, engineProtocolKey } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { engineSpec } from "@sma1lboy/rove-core/engine/engine-spec.ts"
import {
  defaultEngineCommand,
  engineCommandKey,
  engineNameKey,
  engineRenamedFrom,
  humanizeSlug,
} from "@sma1lboy/rove-core/engine/interactive-command.ts"
import {
  ENGINE_PROFILES_STATE_KEY,
  isValidProfileName,
  listProfilesForVendor,
  parseEngineProfiles,
} from "@sma1lboy/rove-core/engine/profiles.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/registry.ts"
import { isObject } from "@sma1lboy/rove-core/lib/is-object.ts"
import { inEngineOrder } from "@sma1lboy/rove-core/state/repos.ts"
import { getGlobalDefaultVendor, setGlobalDefaultVendor } from "@sma1lboy/rove-core/state/vendor-prefs.ts"
import { DEFAULT_TASK_VENDOR, type VendorId } from "@sma1lboy/rove-core/types/task.ts"
import { ALL_VENDORS, isBuiltinVendor } from "@sma1lboy/rove-core/types/vendor.ts"
import { useEffect, useState } from "react"
import type { KVContext } from "../../context/kv"
import { t } from "../../i18n"
import type { DialogContext } from "../../ui/dialog"
import { EngineProfilesDialog } from "../engine-profiles-dialog"
import { EngineProtocolPickerDialog } from "../engine-protocol-picker-dialog"
import { RenameTaskDialog } from "../rename-task-dialog"

function idList(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string" && s.trim().length > 0) : []
}

export function useEngineSettings(
  kv: KVContext,
  dialog: DialogContext,
  onEngineListShrunk: (maxIndex: number) => void,
) {
  const [detected, setDetected] = useState<readonly VendorId[]>([])
  useEffect(() => {
    void installedEngineIds().then(setDetected)
  }, [])

  function setListed(key: "customEngineIds" | "disabledEngineIds", id: string, listed: boolean): void {
    kv.update(key, (current) => {
      const rest = idList(current).filter((entry) => entry !== id)
      return listed ? [...rest, id] : rest
    })
  }

  function customEngines(): string[] {
    return idList(kv.get("customEngineIds", []))
  }
  function engineList(): VendorId[] {
    const found = [...new Set([...ALL_VENDORS, ...customEngines(), ...detected])]
    return inEngineOrder(found, idList(kv.get("engineOrder", [])), (id) => id)
  }
  function isCustomEngine(vendor: VendorId): boolean {
    return customEngines().includes(vendor)
  }

  function disabledEngines(): string[] {
    return idList(kv.get("disabledEngineIds", []))
  }
  function isEngineEnabled(vendor: VendorId): boolean {
    return !disabledEngines().includes(vendor)
  }
  function toggleEngineEnabled(vendor: VendorId, candidates: readonly VendorId[] = engineList()): void {
    const off = disabledEngines()
    if (off.includes(vendor)) {
      setListed("disabledEngineIds", vendor, false)
      return
    }
    const remaining = candidates.filter((id) => id !== vendor && !off.includes(id))
    if (remaining.length === 0) return
    if (defaultEngine === vendor) {
      const nextDefault = remaining.find((id) => isBuiltinVendor(id) || isCustomEngine(id))
      if (!nextDefault) return
      setEngineDefault(nextDefault)
    }
    setListed("disabledEngineIds", vendor, true)
  }
  function engineOverride(vendor: VendorId): string {
    const v = kv.get(engineCommandKey(vendor), "")
    return typeof v === "string" ? v.trim() : ""
  }
  function engineCommandText(vendor: VendorId): string {
    return engineOverride(vendor) || defaultEngineCommand(vendor).join(" ")
  }
  function engineHasCommandOverride(vendor: VendorId): boolean {
    return engineOverride(vendor).length > 0
  }
  function engineRenamedFromName(vendor: VendorId): string | undefined {
    return engineRenamedFrom(vendor, engineNameOverride(vendor))
  }
  function engineIsDefault(vendor: VendorId): boolean {
    return !isCustomEngine(vendor) && engineOverride(vendor).length === 0 && !engineNameIsCustom(vendor)
  }
  function engineNameOverride(vendor: VendorId): string {
    const v = kv.get(engineNameKey(vendor), "")
    return typeof v === "string" ? v.trim() : ""
  }
  function engineNameIsCustom(vendor: VendorId): boolean {
    return engineNameOverride(vendor).length > 0
  }
  function engineProtocol(vendor: VendorId): VendorId | undefined {
    const raw = kv.get(engineProtocolKey(vendor), "")
    const declared = typeof raw === "string" ? raw.trim() : ""
    return declared && ENGINE_PROTOCOLS.includes(declared) ? declared : undefined
  }
  function engineName(vendor: VendorId): string {
    return engineNameOverride(vendor) || engineEntry(vendor).displayName
  }

  const [defaultEngine, setDefaultEngineState] = useState<VendorId>(
    () => getGlobalDefaultVendor() ?? DEFAULT_TASK_VENDOR,
  )
  function setEngineDefault(vendor: VendorId): void {
    setGlobalDefaultVendor(vendor)
    kv.set("defaultVendor", vendor)
    setDefaultEngineState(vendor)
  }

  function chooseDefaultEngine(vendor: VendorId): void {
    if (disabledEngines().includes(vendor)) setListed("disabledEngineIds", vendor, false)
    setEngineDefault(vendor)
  }

  async function editEngine(vendor: VendorId): Promise<void> {
    const next = await RenameTaskDialog.show(dialog, engineCommandText(vendor), {
      dialogTitle: t("settings.engines.launchCommandTitle", { name: engineName(vendor) }),
      fieldLabel: t("settings.field.command"),
      submitLabel: t("settings.action.save"),
      allowEmpty: true,
    })
    if (next === undefined) return
    kv.set(engineCommandKey(vendor), next.trim())
  }
  async function renameEngine(vendor: VendorId): Promise<void> {
    const next = await RenameTaskDialog.show(dialog, engineName(vendor), {
      dialogTitle: t("settings.engines.displayNameTitle", { name: engineName(vendor) }),
      fieldLabel: t("settings.field.name"),
      submitLabel: t("settings.action.save"),
      allowEmpty: true,
    })
    if (next === undefined) return
    kv.set(engineNameKey(vendor), next.trim())
  }
  function engineProfiles(vendor: VendorId): readonly { name: string; description?: string }[] | undefined {
    if (!engineSpec(vendor).profileConfig) return undefined
    return listProfilesForVendor(vendor, parseEngineProfiles(kv.get(ENGINE_PROFILES_STATE_KEY, {})))
  }
  function writeProfiles(mutate: (all: Record<string, unknown>) => void): void {
    kv.update(ENGINE_PROFILES_STATE_KEY, (current) => {
      const all = isObject(current) ? { ...current } : {}
      mutate(all)
      return all
    })
  }
  async function manageProfiles(vendor: VendorId): Promise<void> {
    for (;;) {
      const profiles = engineProfiles(vendor)
      if (!profiles) return
      const pick = await EngineProfilesDialog.show(dialog, { engineName: engineName(vendor), profiles })
      if (!pick) return
      if ("remove" in pick) {
        writeProfiles((all) => {
          delete all[pick.remove]
        })
        continue
      }
      const typed = await RenameTaskDialog.show(dialog, "", {
        dialogTitle: t("settings.engines.profiles.addTitle", { name: engineName(vendor) }),
        fieldLabel: t("settings.engines.profiles.nameField"),
        submitLabel: t("settings.action.add"),
      })
      const name = typed?.trim() ?? ""
      if (!isValidProfileName(name)) continue
      writeProfiles((all) => {
        if (all[name] === undefined) all[name] = { vendor }
      })
    }
  }
  function resetEngine(vendor: VendorId): void {
    kv.set(engineCommandKey(vendor), "")
    kv.set(engineNameKey(vendor), "")
    if (isCustomEngine(vendor)) {
      kv.set(engineProtocolKey(vendor), "")
      setListed("customEngineIds", vendor, false)
      onEngineListShrunk(engineList().length)
    }
  }
  async function addEngineFlow(): Promise<void> {
    const idRaw = await RenameTaskDialog.show(dialog, "", {
      dialogTitle: t("settings.engines.addTitle"),
      fieldLabel: t("settings.field.id"),
      submitLabel: t("settings.action.next"),
      placeholder: t("settings.engines.idPlaceholder"),
    })
    if (idRaw === undefined) return
    const id = idRaw.trim().toLowerCase()
    if (!id || isBuiltinVendor(id) || customEngines().includes(id)) return
    const command = await RenameTaskDialog.show(dialog, "", {
      dialogTitle: t("settings.engines.addStepTitle", { id }),
      fieldLabel: t("settings.field.command"),
      submitLabel: t("settings.action.next"),
      placeholder: t("settings.engines.commandPlaceholder"),
    })
    if (command === undefined) return
    const protocol = await EngineProtocolPickerDialog.show(dialog, { engineId: id })
    if (protocol === undefined) return
    const name = await RenameTaskDialog.show(dialog, id, {
      dialogTitle: t("settings.engines.addStepTitle", { id }),
      fieldLabel: t("settings.field.name"),
      submitLabel: t("settings.action.add"),
      allowEmpty: true,
    })
    setListed("customEngineIds", id, true)
    if (command.trim()) kv.set(engineCommandKey(id), command.trim())
    if (protocol && ENGINE_PROTOCOLS.includes(protocol)) kv.set(engineProtocolKey(id), protocol)
    const typedName = name?.trim() ?? ""
    kv.set(engineNameKey(id), typedName && typedName !== id ? typedName : humanizeSlug(id))
  }

  return {
    engineList,
    isCustomEngine,
    isEngineEnabled,
    toggleEngineEnabled,
    engineName,
    engineProtocol,
    engineCommandText,
    engineHasCommandOverride,
    engineRenamedFromName,
    engineIsDefault,
    defaultEngine,
    setEngineDefault,
    chooseDefaultEngine,
    editEngine,
    renameEngine,
    resetEngine,
    addEngineFlow,
    engineProfiles,
    manageProfiles,
  }
}
