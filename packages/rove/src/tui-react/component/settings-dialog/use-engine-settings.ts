import { ENGINE_PROTOCOLS, engineProtocolKey } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineSpec } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { installedEngineIds } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import {
  ENGINE_PROFILES_STATE_KEY,
  isValidProfileName,
  listProfilesForVendor,
  parseEngineProfiles,
} from "@sma1lboy/rove-core/engine/routing/profiles.ts"
import {
  defaultEngineCommand,
  engineCommandKey,
  engineNameKey,
  engineRenamedFrom,
  humanizeSlug,
} from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { getGlobalDefaultVendor, setGlobalDefaultVendor } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { inEngineOrder } from "@sma1lboy/rove-core/state/repos/repos.ts"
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

function setEngineListed(
  kv: KVContext,
  key: "customEngineIds" | "disabledEngineIds",
  id: string,
  listed: boolean,
): void {
  kv.update(key, (current) => {
    const rest = idList(current).filter((entry) => entry !== id)
    return listed ? [...rest, id] : rest
  })
}

function writeEngineProfiles(kv: KVContext, mutate: (all: Record<string, unknown>) => void): void {
  kv.update(ENGINE_PROFILES_STATE_KEY, (current) => {
    const all = isObject(current) ? { ...current } : {}
    mutate(all)
    return all
  })
}

async function manageEngineProfilesFlow(
  kv: KVContext,
  dialog: DialogContext,
  vendor: VendorId,
  engineName: (vendor: VendorId) => string,
  engineProfiles: (vendor: VendorId) => readonly { name: string; description?: string }[] | undefined,
): Promise<void> {
  let draftName = ""
  let draftError: string | undefined
  for (;;) {
    const profiles = engineProfiles(vendor)
    if (!profiles) return
    const pick = await EngineProfilesDialog.show(dialog, { engineName: engineName(vendor), profiles })
    if (!pick) return
    if ("remove" in pick) {
      writeEngineProfiles(kv, (all) => {
        delete all[pick.remove]
      })
      continue
    }
    for (;;) {
      const typed = await RenameTaskDialog.show(dialog, draftName, {
        dialogTitle: t("settings.engines.profiles.addTitle", { name: engineName(vendor) }),
        fieldLabel: t("settings.engines.profiles.nameField"),
        submitLabel: t("settings.action.add"),
        ...(draftError ? { error: draftError } : {}),
      })
      if (typed === undefined) return
      draftName = typed
      const name = typed.trim()
      if (!name) continue
      if (!isValidProfileName(name)) {
        draftError = t("settings.engines.profiles.invalidName")
        continue
      }
      const storedProfiles = kv.get(ENGINE_PROFILES_STATE_KEY, {})
      if (isObject(storedProfiles) && storedProfiles[name] !== undefined) {
        draftError = t("settings.engines.profiles.nameTaken", { name })
        continue
      }
      writeEngineProfiles(kv, (all) => {
        all[name] = { vendor }
      })
      draftName = ""
      draftError = undefined
      break
    }
  }
}

async function addCustomEngineFlow(kv: KVContext, dialog: DialogContext): Promise<void> {
  let draftId = ""
  let draftError: string | undefined
  let id = ""
  for (;;) {
    const idRaw = await RenameTaskDialog.show(dialog, draftId, {
      dialogTitle: t("settings.engines.addTitle"),
      fieldLabel: t("settings.field.id"),
      submitLabel: t("settings.action.next"),
      placeholder: t("settings.engines.idPlaceholder"),
      ...(draftError ? { error: draftError } : {}),
    })
    if (idRaw === undefined) return
    draftId = idRaw
    id = idRaw.trim().toLowerCase()
    if (!id) {
      draftError = undefined
      continue
    }
    if (isBuiltinVendor(id) || idList(kv.get("customEngineIds", [])).includes(id)) {
      draftError = t("settings.engines.idTaken", { id })
      continue
    }
    break
  }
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
  setEngineListed(kv, "customEngineIds", id, true)
  if (command.trim()) kv.set(engineCommandKey(id), command.trim())
  if (protocol && ENGINE_PROTOCOLS.includes(protocol)) kv.set(engineProtocolKey(id), protocol)
  const typedName = name?.trim() ?? ""
  kv.set(engineNameKey(id), typedName && typedName !== id ? typedName : humanizeSlug(id))
}

function createEngineQueries(kv: KVContext, detected: readonly VendorId[]) {
  const customEngines = (): string[] => idList(kv.get("customEngineIds", []))
  const engineList = (): VendorId[] => {
    const found = [...new Set([...ALL_VENDORS, ...customEngines(), ...detected])]
    return inEngineOrder(found, idList(kv.get("engineOrder", [])), (id) => id)
  }
  const isCustomEngine = (vendor: VendorId): boolean => customEngines().includes(vendor)
  const disabledEngines = (): string[] => idList(kv.get("disabledEngineIds", []))
  const engineOverride = (vendor: VendorId): string => {
    const v = kv.get(engineCommandKey(vendor), "")
    return typeof v === "string" ? v.trim() : ""
  }
  const engineNameOverride = (vendor: VendorId): string => {
    const v = kv.get(engineNameKey(vendor), "")
    return typeof v === "string" ? v.trim() : ""
  }
  const engineName = (vendor: VendorId): string => engineNameOverride(vendor) || engineEntry(vendor).displayName
  const engineCommandText = (vendor: VendorId): string =>
    engineOverride(vendor) || defaultEngineCommand(vendor).join(" ")
  const engineProfiles = (vendor: VendorId): readonly { name: string; description?: string }[] | undefined => {
    if (!engineSpec(vendor).profileConfig) return undefined
    return listProfilesForVendor(vendor, parseEngineProfiles(kv.get(ENGINE_PROFILES_STATE_KEY, {})))
  }
  return {
    engineList,
    isCustomEngine,
    disabledEngines,
    isEngineEnabled: (vendor: VendorId): boolean => !disabledEngines().includes(vendor),
    engineName,
    engineProtocol: (vendor: VendorId): VendorId | undefined => {
      const raw = kv.get(engineProtocolKey(vendor), "")
      const declared = typeof raw === "string" ? raw.trim() : ""
      return declared && ENGINE_PROTOCOLS.includes(declared) ? declared : undefined
    },
    engineCommandText,
    engineHasCommandOverride: (vendor: VendorId): boolean => engineOverride(vendor).length > 0,
    engineRenamedFromName: (vendor: VendorId): string | undefined =>
      engineRenamedFrom(vendor, engineNameOverride(vendor)),
    engineIsDefault: (vendor: VendorId): boolean =>
      !isCustomEngine(vendor) && engineOverride(vendor).length === 0 && engineNameOverride(vendor).length === 0,
    engineProfiles,
  }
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

  const queries = createEngineQueries(kv, detected)
  const [defaultEngine, setDefaultEngineState] = useState<VendorId>(
    () => getGlobalDefaultVendor() ?? DEFAULT_TASK_VENDOR,
  )
  function setEngineDefault(vendor: VendorId): void {
    setGlobalDefaultVendor(vendor)
    kv.set("defaultVendor", vendor)
    setDefaultEngineState(vendor)
  }

  function toggleEngineEnabled(vendor: VendorId, candidates: readonly VendorId[] = queries.engineList()): void {
    const off = queries.disabledEngines()
    if (off.includes(vendor)) {
      setEngineListed(kv, "disabledEngineIds", vendor, false)
      return
    }
    const remaining = candidates.filter((id) => id !== vendor && !off.includes(id))
    if (remaining.length === 0) return
    if (defaultEngine === vendor) {
      const nextDefault = remaining.find((id) => isBuiltinVendor(id) || queries.isCustomEngine(id))
      if (!nextDefault) return
      setEngineDefault(nextDefault)
    }
    setEngineListed(kv, "disabledEngineIds", vendor, true)
  }

  return {
    engineList: queries.engineList,
    isCustomEngine: queries.isCustomEngine,
    isEngineEnabled: queries.isEngineEnabled,
    toggleEngineEnabled,
    engineName: queries.engineName,
    engineProtocol: queries.engineProtocol,
    engineCommandText: queries.engineCommandText,
    engineHasCommandOverride: queries.engineHasCommandOverride,
    engineRenamedFromName: queries.engineRenamedFromName,
    engineIsDefault: queries.engineIsDefault,
    defaultEngine,
    setEngineDefault,
    chooseDefaultEngine: (vendor: VendorId) => {
      if (queries.disabledEngines().includes(vendor)) setEngineListed(kv, "disabledEngineIds", vendor, false)
      setEngineDefault(vendor)
    },
    editEngine: async (vendor: VendorId) => {
      const next = await RenameTaskDialog.show(dialog, queries.engineCommandText(vendor), {
        dialogTitle: t("settings.engines.launchCommandTitle", { name: queries.engineName(vendor) }),
        fieldLabel: t("settings.field.command"),
        submitLabel: t("settings.action.save"),
        allowEmpty: true,
      })
      if (next !== undefined) kv.set(engineCommandKey(vendor), next.trim())
    },
    renameEngine: async (vendor: VendorId) => {
      const next = await RenameTaskDialog.show(dialog, queries.engineName(vendor), {
        dialogTitle: t("settings.engines.displayNameTitle", { name: queries.engineName(vendor) }),
        fieldLabel: t("settings.field.name"),
        submitLabel: t("settings.action.save"),
        allowEmpty: true,
      })
      if (next !== undefined) kv.set(engineNameKey(vendor), next.trim())
    },
    resetEngine: (vendor: VendorId) => {
      kv.set(engineCommandKey(vendor), "")
      kv.set(engineNameKey(vendor), "")
      if (queries.isCustomEngine(vendor)) {
        kv.set(engineProtocolKey(vendor), "")
        setEngineListed(kv, "customEngineIds", vendor, false)
        onEngineListShrunk(queries.engineList().length)
      }
    },
    addEngineFlow: () => addCustomEngineFlow(kv, dialog),
    engineProfiles: queries.engineProfiles,
    manageProfiles: (vendor: VendorId) =>
      manageEngineProfilesFlow(kv, dialog, vendor, queries.engineName, queries.engineProfiles),
  }
}
