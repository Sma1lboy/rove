import { constants, accessSync, existsSync, lstatSync, realpathSync } from "node:fs"
import path from "node:path"
import { updateSharedJsonSync } from "@sma1lboy/rove-core/engine/core/shared-config-write.ts"
import {
  claudeGlobalConfigPath,
  vendorConfigHome,
  vendorWriteHomeDeps,
} from "@sma1lboy/rove-core/engine/core/vendor-home.ts"
import { isBotWork } from "@sma1lboy/rove-core/engine/headless/kept-mode.ts"
import { realPathOrSelf } from "@sma1lboy/rove-core/lib/node/real-path.ts"
import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"

const NO_BOT_IMPORTS = { hasClaudeMdExternalIncludesApproved: false, hasClaudeMdExternalIncludesWarningShown: true }

export function trustClaudeWorktree(worktreePath: string, home?: string, opts: { exact?: boolean } = {}): void {
  if (opts.exact && !(realpathSync(worktreePath) === worktreePath && lstatSync(worktreePath).isDirectory())) {
    throw new Error("Refusing to trust a worktree that moved")
  }
  const resolved = opts.exact ? worktreePath : realPathOrSelf(worktreePath)
  const project = process.platform === "win32" ? resolved.replaceAll("\\", "/") : resolved
  const deps = vendorWriteHomeDeps(home)
  const current = claudeGlobalConfigPath(deps.env, deps.home())
  const legacy = path.join(vendorConfigHome("claude", deps), ".config.json")
  const stat = lstatSync(legacy, { throwIfNoEntry: false })
  const useLegacy = stat?.isFile() && (stat.size > 0 || ((stat.mode & 0o222) !== 0 && !existsSync(current)))
  const file = useLegacy ? legacy : current
  const target = lstatSync(file, { throwIfNoEntry: false })
  if (stat?.isSymbolicLink() || target?.isSymbolicLink()) {
    throw new Error("Refusing to replace a symlinked Claude config")
  }
  if (target) accessSync(file, constants.W_OK)
  updateSharedJsonSync(
    file,
    (raw) => {
      if (raw === undefined) return {}
      const doc: unknown = JSON.parse(raw)
      if (!isObject(doc)) throw new Error("Claude trust config must be a JSON object")
      return doc
    },
    (doc) => {
      if (doc.projects !== undefined && !isObject(doc.projects)) {
        throw new Error("Claude trust projects must be an object")
      }
      const projects = { ...doc.projects }
      const existing = Object.hasOwn(projects, project) ? projects[project] : {}
      if (!isObject(existing)) throw new Error("Claude trust project must be an object")
      const unasked = isBotWork(resolved) && existing.hasClaudeMdExternalIncludesWarningShown !== true
      if (existing.hasTrustDialogAccepted === true && !unasked) return undefined
      projects[project] = {
        ...existing,
        hasTrustDialogAccepted: true,
        hasCompletedProjectOnboarding: true,
        ...(unasked ? NO_BOT_IMPORTS : {}),
      }
      return JSON.stringify({ ...doc, projects }, null, 2)
    },
  )
}
