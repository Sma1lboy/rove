import path from "node:path"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import { realPathOrSelf } from "../../../lib/node/real-path.ts"
import { updateSharedJsonSync } from "../../core/shared-config-write.ts"
import { type VendorHomeDeps, vendorAgentDir } from "../../core/vendor-home.ts"

function piTrustPath(deps?: VendorHomeDeps): string {
  return path.join(vendorAgentDir("pi", deps), "trust.json")
}

export function trustPiWorktree(worktreePath: string, deps?: VendorHomeDeps): void {
  const resolved = realPathOrSelf(worktreePath)
  try {
    updateSharedJsonSync(
      piTrustPath(deps),
      (raw) => {
        if (raw === undefined) return {}
        const parsed: unknown = JSON.parse(raw)
        return isObject(parsed) ? parsed : undefined
      },
      (doc) => {
        if (doc[resolved] === true) return undefined
        const merged: Record<string, boolean> = {}
        for (const [key, value] of Object.entries(doc)) merged[key] = value === true
        merged[resolved] = true
        return `${JSON.stringify(merged, null, 2)}\n`
      },
    )
  } catch {}
}
