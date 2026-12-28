import { document } from "../dom/document.ts"
import { DocumentSelection, Range } from "../dom/selection.ts"

const G = globalThis as any

export function install() {
  const selection = new DocumentSelection()
  G.Range = Range
  G.Selection = DocumentSelection
  G.getSelection = () => selection
  document.createRange = () => new Range()
}
