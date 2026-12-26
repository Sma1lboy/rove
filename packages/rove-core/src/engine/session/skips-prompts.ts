import { argvHasFlag, flagValue } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { sessionProtocol } from "../core/engine-presets.ts"
import { engineSpec } from "../core/engine-spec.ts"
import type { ForegroundEngine } from "./foreground.ts"

export function startedWithoutPrompts({ vendor, argv }: Pick<ForegroundEngine, "vendor" | "argv">): boolean {
  const words = argv.split(/\s+/)
  const flag = engineSpec(sessionProtocol(vendor)).permissionBypass?.present[0]
  return (
    (flag !== undefined && argvHasFlag(words, flag)) ||
    argvHasFlag(words, "--yolo") ||
    flagValue(words, "--permission-mode") === "bypassPermissions" ||
    [flagValue(words, "-a"), flagValue(words, "--ask-for-approval")].includes("never")
  )
}
