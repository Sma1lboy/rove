import {
  type AutoRoutingTable,
  type AutoRoutingTier,
  type TierBlock,
  autoRoutingKey,
  readAutoRoutingTable,
  tierBlock,
} from "@sma1lboy/rove-core/engine/routing/auto-routing.ts"
import { engineOfferable } from "@sma1lboy/rove-core/engine/routing/engine-health.ts"
import type { EngineStatus } from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/task.ts"
import type { KVContext } from "../../context/kv"
import type { DialogContext } from "../../ui/dialog"
import { EnginePickerDialog } from "../engine-picker-dialog"

export interface AutoRoutingSettings {
  readonly table: AutoRoutingTable | null
  readonly block: (tier: AutoRoutingTier) => TierBlock | null | undefined
  readonly edit: (tier: AutoRoutingTier) => Promise<void>
}

function idList(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string" && s.trim().length > 0) : []
}

export function useAutoRoutingSettings(
  kv: KVContext,
  dialog: DialogContext,
  engineList: () => readonly VendorId[],
  statuses: readonly EngineStatus[] | null,
): AutoRoutingSettings {
  const table = readAutoRoutingTable((key) => kv.get(key))
  const engineIds = new Set(engineList())
  const byVendor = new Map((statuses ?? []).map((s) => [s.vendor, s]))

  function block(tier: AutoRoutingTier): TierBlock | null | undefined {
    if (!table) return undefined
    if (statuses === null) return undefined
    return tierBlock(table[tier], {
      engineIds,
      binaryFound: (engine) => byVendor.get(engine)?.binary.found,
      accountKind: (engine) => byVendor.get(engine)?.account?.kind ?? null,
    })
  }

  async function edit(tier: AutoRoutingTier): Promise<void> {
    const current = table?.[tier]
    const off = idList(kv.get("disabledEngineIds", []))
    const custom = idList(kv.get("customEngineIds", []))
    const engines = engineList().filter(
      (id) =>
        id === current?.engine ||
        engineOfferable({
          installed: byVendor.get(id)?.binary.found,
          custom: custom.includes(id),
          disabled: off.includes(id),
        }),
    )
    const pick = await EnginePickerDialog.show(dialog, {
      engines: engines.length > 0 ? engines : current ? [current.engine] : [],
      current: current?.engine ?? engines[0] ?? "claude",
      currentEffort: current?.effort,
      currentModel: current?.model,
    })
    if (!pick) return
    kv.set(autoRoutingKey(tier, "engine"), pick.vendor)
    kv.set(autoRoutingKey(tier, "model"), pick.model ?? "")
    kv.set(autoRoutingKey(tier, "effort"), pick.effort ?? "")
  }

  return { table, block, edit }
}
