import { join } from "node:path"
import { updateSharedJsonSync } from "../../core/shared-config-write.ts"
import { userHome } from "../../core/vendor-home.ts"

export function trustAntigravityWorktree(worktreePath: string, home: string = userHome()): void {
  updateSharedJsonSync(
    join(home, ".gemini", "antigravity-cli", "settings.json"),
    (raw) => {
      if (raw === undefined) return {}
      try {
        return JSON.parse(raw) as Record<string, unknown>
      } catch {
        return undefined
      }
    },
    (doc) => {
      const existing = Array.isArray(doc.trustedWorkspaces) ? (doc.trustedWorkspaces as unknown[]) : []
      if (existing.includes(worktreePath)) return undefined
      return `${JSON.stringify({ ...doc, trustedWorkspaces: [...existing, worktreePath] }, null, 2)}\n`
    },
  )
}
