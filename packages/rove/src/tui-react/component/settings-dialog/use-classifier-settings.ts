import { displayEndpoint } from "@sma1lboy/rove-client/settings/model.ts"
import { readClassifierConfig } from "@sma1lboy/rove-core/engine/routing/auto-routing-classifier.ts"
import { type SecretSource, secretStatus, writeSecret } from "@sma1lboy/rove-core/state/integrations/secrets.ts"
import type { KVContext } from "../../context/kv"
import { useT } from "../../i18n"
import type { DialogContext } from "../../ui/dialog"
import { DialogConfirm } from "../../ui/dialog-confirm"
import { RenameTaskDialog } from "../rename-task-dialog"

const MODE_KEY = "autoRouting.classifier"
const ENDPOINT_KEY = "autoRouting.classifierEndpoint"
const THRESHOLD_KEY = "autoRouting.classifierThreshold"

const LOOPBACK = /^(?:localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|.+\.localhost)$/i

export type ClassifierMode = "off" | "jev" | "custom"

export interface ClassifierSettings {
  readonly mode: ClassifierMode
  readonly endpoint: string
  readonly threshold: number
  readonly keyEnv: string
  readonly keySource: SecretSource
  readonly keyConfigured: boolean
  readonly keyHint: string
  readonly editKey: () => Promise<void>
  readonly cycle: () => void
  readonly editEndpoint: () => Promise<void>
  readonly editThreshold: () => Promise<void>
}

function stringAt(kv: KVContext, key: string): string {
  const v = kv.get(key, "")
  return typeof v === "string" ? v.trim() : ""
}

function acceptableEndpoint(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol === "https:") return true
  return parsed.protocol === "http:" && LOOPBACK.test(parsed.hostname)
}

async function editClassifierEndpoint(
  kv: KVContext,
  dialog: DialogContext,
  t: ReturnType<typeof useT>,
  endpoint: string,
  mode: ClassifierMode,
): Promise<void> {
  const next = await RenameTaskDialog.show(dialog, endpoint, {
    dialogTitle: t("settings.autoRouting.endpointTitle"),
    fieldLabel: t("settings.autoRouting.endpointField"),
    submitLabel: t("settings.action.save"),
    placeholder: "https://tiers.internal/pick",
    allowEmpty: true,
  })
  if (next === undefined) return
  const url = next.trim()
  if (!url) {
    kv.set(ENDPOINT_KEY, "")
    if (mode === "custom") kv.set(MODE_KEY, "off")
    return
  }
  if (!acceptableEndpoint(url)) {
    await DialogConfirm.show(
      dialog,
      t("settings.autoRouting.endpointInvalidTitle"),
      t("settings.autoRouting.endpointInvalidBody"),
      "cancel",
    )
    return
  }
  kv.set(ENDPOINT_KEY, url)
  if (mode === "custom") kv.set(MODE_KEY, url)
}

async function editClassifierThreshold(
  kv: KVContext,
  dialog: DialogContext,
  t: ReturnType<typeof useT>,
  threshold: number,
): Promise<void> {
  const next = await RenameTaskDialog.show(dialog, threshold.toFixed(2), {
    dialogTitle: t("settings.autoRouting.thresholdTitle"),
    fieldLabel: t("settings.autoRouting.thresholdField"),
    submitLabel: t("settings.action.save"),
    placeholder: "0.50",
  })
  if (next === undefined) return
  const n = Number.parseFloat(next.trim())
  if (!Number.isFinite(n) || n < 0 || n > 1) {
    await DialogConfirm.show(
      dialog,
      t("settings.autoRouting.thresholdInvalidTitle"),
      t("settings.autoRouting.thresholdInvalidBody"),
      "cancel",
    )
    return
  }
  kv.set(THRESHOLD_KEY, n)
}

async function editClassifierKey(
  dialog: DialogContext,
  t: ReturnType<typeof useT>,
  keyEnv: string | undefined,
): Promise<void> {
  if (!keyEnv) {
    await DialogConfirm.show(
      dialog,
      t("settings.autoRouting.keyNoVariableTitle"),
      t("settings.autoRouting.keyNoVariableBody"),
      "cancel",
    )
    return
  }
  const next = await RenameTaskDialog.show(dialog, "", {
    dialogTitle: t("settings.autoRouting.keyTitle", { env: keyEnv }),
    fieldLabel: keyEnv,
    submitLabel: t("settings.action.save"),
    placeholder: t("settings.autoRouting.keyPlaceholder"),
    allowEmpty: true,
  })
  if (next === undefined) return
  try {
    writeSecret(keyEnv, next.trim())
  } catch (err) {
    await DialogConfirm.show(
      dialog,
      t("settings.autoRouting.keyWriteFailedTitle"),
      t("settings.autoRouting.keyWriteFailedBody", { reason: err instanceof Error ? err.message : String(err) }),
      "cancel",
    )
  }
}

export function useClassifierSettings(
  kv: KVContext,
  dialog: DialogContext,
  visible: boolean,
  env: NodeJS.ProcessEnv = process.env,
): ClassifierSettings {
  const t = useT()
  const config = readClassifierConfig((key) => kv.get(key))
  const mode: ClassifierMode = config.mode.kind === "url" ? "custom" : config.mode.kind === "jev" ? "jev" : "off"
  const remembered = stringAt(kv, ENDPOINT_KEY)
  const endpoint = displayEndpoint(config.mode.kind, stringAt(kv, MODE_KEY), remembered)

  function cycle(): void {
    if (mode === "off") {
      kv.set(MODE_KEY, "jev")
      return
    }
    if (mode === "jev") {
      kv.set(MODE_KEY, remembered || "off")
      return
    }
    if (endpoint) kv.set(ENDPOINT_KEY, endpoint)
    kv.set(MODE_KEY, "off")
  }

  const key = visible && config.keyEnv ? secretStatus(config.keyEnv, env) : { source: "none" as const, hint: "" }
  return {
    mode,
    endpoint,
    threshold: config.threshold,
    keyEnv: config.keyEnv ?? "",
    keySource: key.source,
    keyHint: key.hint,
    keyConfigured: config.keyEnv !== undefined,
    cycle,
    editEndpoint: () => editClassifierEndpoint(kv, dialog, t, endpoint, mode),
    editThreshold: () => editClassifierThreshold(kv, dialog, t, config.threshold),
    editKey: () => editClassifierKey(dialog, t, config.keyEnv),
  }
}
