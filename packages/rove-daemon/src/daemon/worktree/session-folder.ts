import { realpathSync } from "node:fs"
import { mkdir, mkdtemp, rmdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "../../compat-env.ts"
import { samePath } from "../../path-identity.ts"
import { resolveProductHomeDir } from "../infra/product-paths.ts"

export function sessionFoldersRoot(homeDir = resolveProductHomeDir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "sessions")
}

export function isDirectlyIn(root: string, path: string): boolean {
  try {
    return samePath(realpathSync(dirname(path)), realpathSync(root))
  } catch {
    return false
  }
}

export const isSessionFolder = (path: string): boolean => isDirectlyIn(sessionFoldersRoot(), path)

export async function makeSessionFolder(now = new Date()): Promise<string> {
  const root = sessionFoldersRoot()
  await mkdir(root, { recursive: true })
  return mkdtemp(join(root, `${now.toLocaleDateString("sv-SE")}-`))
}

export async function restoreSessionFolder(path: string): Promise<void> {
  if (samePath(dirname(path), sessionFoldersRoot())) await mkdir(path, { recursive: true })
}

export async function dropEmptySessionFolder(path: string): Promise<void> {
  await rmdir(path).catch(() => {})
}
