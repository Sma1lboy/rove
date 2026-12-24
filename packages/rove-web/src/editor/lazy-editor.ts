import { chunk, view } from "../shell/lazy-views.tsx"

export const SourceEditor = view(
  chunk(() => import("./source-editor.tsx")),
  "SourceEditor",
)
export const CompareDialog = view(
  chunk(() => import("./compare-dialog.tsx")),
  "CompareDialog",
)
export const RichEditor = view(
  chunk(() => import("./rich/rich-editor.tsx")),
  "RichEditor",
)
