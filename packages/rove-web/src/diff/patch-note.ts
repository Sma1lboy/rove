import type { PatchNote } from "@sma1lboy/rove-core/lib/pure/diff-patch.ts"
import { t } from "../i18n/index.ts"

export function patchNoteText(note: PatchNote): string {
  switch (note.kind) {
    case "binary":
      return t("preview.binaryChanged")
    case "mode":
      return t("preview.modeChanged", { from: note.from, to: note.to })
    case "rename":
      return t("preview.renamed", { from: note.from })
    case "empty-file":
      return t(note.change === "added" ? "preview.emptyAdded" : "preview.emptyDeleted")
    case "large":
      return t("preview.large")
    case "unlisted":
      return t("preview.unlisted")
    case "repo":
      return t("preview.repo")
    default:
      return t("preview.unknown")
  }
}
