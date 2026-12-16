import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "../../compat-env.ts"
import { resolveProductHomeDir } from "../infra/product-paths.ts"

export function routineDir(id: string, homeDir = resolveProductHomeDir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "routines", id)
}

export async function ensureRoutineCwd(automation: { id: string; repo?: string; workDir?: string }): Promise<string> {
  if (automation.repo) return automation.repo
  const dir = automation.workDir ?? routineDir(automation.id)
  await mkdir(dir, { recursive: true })
  return dir
}
