import { homedir } from "node:os"
import { updateSharedJsonSync } from "../shared-config-write.ts"
import { bobTrustPath } from "../vendor-home.ts"

const TRUSTED = "TRUST_FOLDER"

export function trustBobWorktree(worktreePath: string, home: string = homedir()): void {
  updateSharedJsonSync(
    bobTrustPath(home),
    (raw) => {
      if (raw === undefined) return {}
      try {
        return JSON.parse(raw) as Record<string, unknown>
      } catch {
        return {}
      }
    },
    (doc) => {
      const folders =
        doc.folders && typeof doc.folders === "object" && !Array.isArray(doc.folders)
          ? (doc.folders as Record<string, unknown>)
          : {}
      if (folders[worktreePath] === TRUSTED) return undefined
      const merged = { ...doc, version: doc.version ?? 1, folders: { ...folders, [worktreePath]: TRUSTED } }
      return `${JSON.stringify(merged, null, 2)}\n`
    },
  )
}
