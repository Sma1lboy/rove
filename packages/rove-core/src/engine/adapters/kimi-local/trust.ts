import { createHash } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { realPathOrSelf } from "../../../lib/node/real-path.ts"
import { vendorConfigHome, vendorWriteHomeDeps } from "../../core/vendor-home.ts"

export function kimiTrustFilePath(worktreePath: string, home?: string): string {
  const resolved = realPathOrSelf(worktreePath)
  const hash = createHash("sha256").update(resolved).digest("hex").slice(0, 12)
  const dir = path.basename(resolved).toLowerCase()
  return path.join(vendorConfigHome("kimi", vendorWriteHomeDeps(home)), "workspace-trust", `wd_${dir}_${hash}`)
}

export function trustKimiWorktree(worktreePath: string, home?: string): void {
  const file = kimiTrustFilePath(worktreePath, home)
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  try {
    writeFileSync(file, JSON.stringify({ root: realPathOrSelf(worktreePath), trustedAt: Date.now() }), {
      mode: 0o600,
      flag: "wx",
    })
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error
  }
}
