import { enterWorkspace, isNarrow } from "../layout.ts"
import { narrowView } from "../panel-layout.ts"
import { createStore } from "../store.ts"

export const packageView = createStore<string | null>(null)

export function showPackageView(view: string | null): void {
  packageView.set(view)
  if (view === null || !isNarrow()) return
  narrowView.set("terminal")
  enterWorkspace()
}
