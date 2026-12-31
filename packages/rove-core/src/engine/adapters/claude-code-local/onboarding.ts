import { isObject } from "../../../lib/pure/is-object.ts"
import { updateSharedJsonSync } from "../../core/shared-config-write.ts"
import { claudeGlobalConfigPath, vendorWriteHomeDeps } from "../../core/vendor-home.ts"

export function skipClaudeFirstScreens(home?: string): void {
  const deps = vendorWriteHomeDeps(home)
  updateSharedJsonSync(
    claudeGlobalConfigPath(deps.env, deps.home()),
    (raw) => {
      const doc: unknown = raw === undefined ? null : JSON.parse(raw)
      return isObject(doc) ? doc : undefined
    },
    (doc) =>
      isObject(doc.oauthAccount) && doc.hasCompletedOnboarding !== true
        ? JSON.stringify({ ...doc, hasCompletedOnboarding: true }, null, 2)
        : undefined,
  )
}
