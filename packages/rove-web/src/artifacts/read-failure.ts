import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { fill } from "../mods/pages-kit.ts"
import { relayResetsAt } from "../relay/relay-spent.ts"
import { partsUnsupported } from "./file-parts.ts"

export const sizeText = (bytes: number): string =>
  bytes < 1_048_576 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1_048_576).toFixed(1)} MB`

const FILE_ERRORS: readonly string[] = ["TOO_LARGE", "NOT_PREVIEWABLE", "NOT_FOUND"]
export const isFileError = (err: unknown): boolean =>
  err instanceof BridgeRequestError && FILE_ERRORS.includes(err.code)

export function readFailure(err: unknown): string {
  if (partsUnsupported(err)) return t("artifact.oldRove")
  if (err instanceof BridgeRequestError) {
    if (err.code === "TOO_LARGE") {
      const size = err.detail?.size
      return fill(t("artifact.tooLarge"), { size: typeof size === "number" ? sizeText(size) : "5 MB+" })
    }
    if (err.code === "NOT_PREVIEWABLE") return t("artifact.notPreviewable")
    if (err.code === "RELAY_MEDIA_SPENT") return t("artifact.mediaSpent", { time: relayResetsAt() })
    if (err.code === "NOT_FOUND") return t("artifact.gone")
  }
  return fill(t("artifact.failed"), { error: err instanceof Error ? err.message : String(err) })
}
