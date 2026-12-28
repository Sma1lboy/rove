import { CONTRIB_ENGINE_IDS } from "@sma1lboy/rove-core/engine/core/contrib-engines.ts"
import {
  GENERIC_PROTOCOL,
  describePreset,
  listEnginePresets,
  protocolSpec,
  resolveCommandProtocol,
  sessionProtocol,
} from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import {
  engineSpec,
  identifiableEngineIds,
  vendorsWithEffortLevels,
} from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import type { EngineModel } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { installedEngineIds, resetAvailableVendorsCache } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { detectEngineStatus } from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import { readEngineVersion } from "@sma1lboy/rove-core/engine/routing/engine-version.ts"
import { ensureModEnginesLoaded } from "@sma1lboy/rove-core/engine/routing/mod-engines.ts"
import {
  listProfilesForVendor,
  loadEngineProfiles,
  resolveEngineProfile,
} from "@sma1lboy/rove-core/engine/routing/profiles.ts"
import { type VendorId, coerceVendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { VerbArgs } from "../../verbs/flags.ts"
import { ApiError, type VerbSpec } from "../../verbs/types.ts"

async function listAllEnginePresets() {
  const presets = await enginePresetsInList()
  const allProfiles = loadEngineProfiles()
  const byProtocol = new Map<string, Promise<readonly EngineModel[] | null>>()
  const modelsOf = (protocol: string) => {
    let pending = byProtocol.get(protocol)
    if (!pending) {
      const list = engineSpec(protocol).listModels
      pending = list ? list().catch(() => null) : Promise.resolve(null)
      byProtocol.set(protocol, pending)
    }
    return pending
  }
  return Promise.all(
    presets.map(async (preset) => {
      const profileVendor = preset.protocol !== GENERIC_PROTOCOL ? preset.protocol : preset.id
      const profiles = listProfilesForVendor(profileVendor, allProfiles)
      return {
        ...preset,
        models: await modelsOf(preset.protocol),
        ...(profiles.length > 0 ? { profiles } : {}),
      }
    }),
  )
}

export async function enginePresetsInList() {
  ensureModEnginesLoaded()
  const presets = [...listEnginePresets()]
  const seen = new Set(presets.map((p) => p.id))
  for (const id of await installedEngineIds()) {
    if (!seen.has(id)) presets.push(describePreset(id))
  }
  return presets
}

function withStatus<T extends { readonly id: string }>(presets: readonly T[]) {
  return Promise.all(
    presets.map(async (preset) => {
      const status = await detectEngineStatus(preset.id as VendorId).catch(() => null)
      if (!status) return preset
      const installed = status.binary.found
      const version = await readEngineVersion(status.vendor, status.binary)
      return {
        ...preset,
        installed,
        ready: installed && status.account?.kind !== "none",
        ...(version ? { version } : {}),
      }
    }),
  )
}

export async function engineListIds(): Promise<readonly string[]> {
  return (await enginePresetsInList()).map((p) => p.id)
}

export const ENGINE_LIST_VERB: VerbSpec = {
  name: "engine-list",
  brief: "List every engine Rove can launch, with its command, protocol and models.",
  group: "discover",
  summary: `List every engine Rove can launch — built-ins, registered presets, the shipped contrib engines whose CLI is on PATH (${CONTRIB_ENGINE_IDS.join(", ")}), and engines contributed by enabled mods — each with its RAW launch command, exactly as it runs. Copy one into \`add --command\` verbatim, or edit its flags first. \`protocol\` is the adapter Rove speaks to it (history, trust, delivery); \`generic\` = none, which still runs fine but loses transcript reads. \`models\` is what the engine can name for \`--model\` (suggestions, not a closed set); null = Rove cannot list them for this engine. \`profiles\` lists configured named profiles from \`engineProfiles\` in state.json when any exist for that engine (omitted otherwise). --status adds \`installed\` (its CLI is on this machine), \`ready\` (installed, and signed in where Rove can read the login) and, where the CLI reports one, \`version\` to each. Returns { engines }.`,
  flags: [
    {
      name: "status",
      type: "bool",
      description:
        "Probe each engine on this machine: adds `installed` and `ready` to every row, and `version` where the CLI reports one. Slower: a missing CLI is also looked for in the login shell.",
    },
  ],
  offline: true,
  handler: async (ctx) => {
    const withProbe = ctx.args.bool("status")
    if (withProbe) resetAvailableVendorsCache()
    const engines = await listAllEnginePresets()
    return { engines: withProbe ? await withStatus(engines) : engines }
  },
}

export function taskEngine(task: Pick<SerializedTask, "command" | "vendor">): VendorId {
  const command = task.command?.trim()
  if (command) {
    const resolved = resolveCommandProtocol(command)
    if (resolved !== GENERIC_PROTOCOL) return resolved
  }
  return sessionProtocol(coerceVendorId(task.vendor))
}

export function assertEngineAcceptsEffort(engine: VendorId, level: string, recover: readonly string[]): void {
  const levels = engineSpec(engine).effortLevels ?? []
  if (levels.length === 0) {
    throw new ApiError(`engine ${engine} declares no reasoning effort levels`, "BAD_EFFORT", {
      engine,
      hint: `Only engines with declared reasoning levels accept one (${vendorsWithEffortLevels().join(", ")} today). Check the task's engine with \`get-task\`.`,
      nextCommandArgs: [...recover],
    })
  }
  if (!levels.includes(level)) {
    throw new ApiError(
      `engine ${engine} does not accept effort level ${JSON.stringify(level)} — it declares ${levels.join(", ")}`,
      "BAD_EFFORT",
      {
        engine,
        levels,
        hint: `Pass one of: ${levels.join(", ")}.`,
        nextCommandArgs: [...recover],
      },
    )
  }
}

export function assertEngineAcceptsModel(engine: VendorId, model: string, recover: readonly string[]): void {
  if (engineSpec(engine).modelArgv) return
  throw new ApiError(`engine ${engine} declares no model flag — it does not accept a model`, "BAD_MODEL", {
    engine,
    hint: "Only engines that declare a model flag accept one; `engine-list` shows `models` per engine.",
    nextCommandArgs: [...recover],
  })
}

export function assertDefaultEngineRunsModel(args: VerbArgs, engine: VendorId, flag: "command" | "vendor" | "engine") {
  const model = args.str("model")?.trim()
  if (!model || !protocolSpec(engine).foreignModel?.(model)) return
  const owner = identifiableEngineIds().find((id) => engineSpec(id).foreignModel?.(model) === false)
  throw new ApiError(
    `--model ${JSON.stringify(model)} belongs to another engine, and with no --${flag} this would start the default engine, ${engine}; nothing was started or saved`,
    "BAD_MODEL",
    {
      engine,
      hint: `Name the engine together with the model. Pass --${flag} ${engine} only when your ${engine} really serves ${JSON.stringify(model)}.`,
      nextCommandArgs: owner ? args.retryWith(flag, owner) : ["api", "engine-list"],
    },
  )
}

export function assertEngineAcceptsProfile(engine: VendorId, profileName: string, recover: readonly string[]): string {
  const trimmed = profileName.trim()
  const protocol = sessionProtocol(engine)
  const resolved = resolveEngineProfile(protocol, trimmed)
  if (resolved.ok) return resolved.profile.name
  if (resolved.reason === "invalid_name") {
    throw new ApiError(
      `--profile ${JSON.stringify(trimmed)} is not a valid profile name (use letters, digits, ".", "_", "-")`,
      "BAD_FLAG",
      {
        profile: trimmed,
        engine: protocol,
        hint: "Choose a profile configured under `engineProfiles` in state.json (`engine-list` shows available profiles).",
        nextCommandArgs: [...recover],
      },
    )
  }
  if (resolved.reason === "vendor_mismatch") {
    throw new ApiError(
      `profile ${JSON.stringify(trimmed)} belongs to engine ${resolved.profileVendor}, not ${protocol}`,
      "PROFILE_VENDOR_MISMATCH",
      {
        profile: trimmed,
        engine: protocol,
        profileVendor: resolved.profileVendor,
        hint: `Pass --command ${resolved.profileVendor} to use profile ${JSON.stringify(trimmed)}, or pick a profile configured for ${protocol} in \`engine-list\`.`,
        nextCommandArgs: [...recover],
      },
    )
  }
  throw new ApiError(
    `profile ${JSON.stringify(trimmed)} is not configured in state.json (engineProfiles)`,
    "PROFILE_NOT_FOUND",
    {
      profile: trimmed,
      engine: protocol,
      hint: "Define it under `engineProfiles` in `~/.config/rove/state.json` or check configured profiles with `engine-list`.",
      nextCommandArgs: [...recover],
    },
  )
}

export function vendorToRecord(task: Pick<SerializedTask, "vendor">, engine: VendorId): VendorId {
  const recorded = coerceVendorId(task.vendor)
  return sessionProtocol(recorded) === engine ? recorded : engine
}
