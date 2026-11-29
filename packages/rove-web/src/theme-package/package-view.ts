/** A view of the active package's own (a tab it adds), by the name the package gave. Rove keeps the name; the package draws it. */

import { enterWorkspace, isNarrow } from "../layout.ts"
import { narrowView } from "../panel-layout.ts"
import { createStore } from "../store.ts"

export const packageView = createStore<string | null>(null)

/** Sets the package's view. On a phone, naming one also brings up the session pane on its terminal view, where `session.body` draws. */
export function showPackageView(view: string | null): void {
  packageView.set(view)
  if (view === null || !isNarrow()) return
  narrowView.set("terminal")
  enterWorkspace()
}
