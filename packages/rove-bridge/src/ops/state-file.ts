import { type StateSnapshot, updateStateFile } from "@sma1lboy/rove-core/state/store.ts"

export function patchStateFile(compute: (fresh: StateSnapshot) => StateSnapshot): void {
  updateStateFile((state) => {
    for (const [key, value] of Object.entries(compute(state))) {
      if (value === undefined) delete state[key]
      else state[key] = value
    }
    return undefined
  })
}
