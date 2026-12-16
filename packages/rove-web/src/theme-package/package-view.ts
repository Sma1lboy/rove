import { narrowView } from "../panels/panel-layout.ts"
import { enterWorkspace, isNarrow } from "../shell/layout.ts"
import { createStore } from "../store.ts"

export const packageView = createStore<string | null>(null)

export function showPackageView(view: string | null): void {
  packageView.set(view)
  if (view === null || !isNarrow()) return
  narrowView.set("terminal")
  enterWorkspace()
}
