import type { GateRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { createStore, useStore } from "../../store.ts"
import { toast } from "../../ui.ts"

const NONE: ReadonlySet<string> = new Set()
const skipped = createStore<ReadonlySet<string>>(NONE)
const undoing = new Set<string>()

const hide = (ids: readonly string[], hidden: boolean): void => {
  const next = new Set(skipped.get())
  for (const id of ids) hidden ? next.add(id) : next.delete(id)
  skipped.set(next)
}

export const useSkippedGates = (): ReadonlySet<string> => useStore(skipped)

export function useUnskipped(gates: readonly GateRow[]): readonly GateRow[] {
  const gone = useSkippedGates()
  return gates.some((gate) => gone.has(gate.id)) ? gates.filter((gate) => !gone.has(gate.id)) : gates
}

export async function skipGates(model: AppModel, gateIds: readonly string[]): Promise<void> {
  const failed = (err: unknown) => {
    const late = err instanceof BridgeRequestError && err.code === "GATE_NOT_OPEN"
    toast(late ? t("inbox.skipSettled") : err instanceof Error ? err.message : String(err), "error")
  }
  hide(gateIds, true)
  try {
    /* act-ok: 1 gate hides at once */
    await model.client.request("gate.skip", { gateIds })
  } catch (err) {
    hide(gateIds, false)
    failed(err)
    return
  }
  const run = () => {
    const key = gateIds.join()
    if (undoing.has(key)) return
    undoing.add(key)
    hide(gateIds, false)
    void model.client
      /* act-ok: 1 undo shows the gate at once */
      .request("gate.unskip", { gateIds })
      .then(
        () => {},
        (err) => {
          hide(gateIds, true)
          failed(err)
        },
      )
      .finally(() => undoing.delete(key))
  }
  toast(t("inbox.skipped"), "info", { label: t("inbox.phone.undo"), run }, undefined, gateIds.join())
}
