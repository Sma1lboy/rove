import { chmodSync } from "node:fs"
import { chmod, mkdir } from "node:fs/promises"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "../../compat-env.ts"

export const OWNER_ONLY_DIR_MODE = 0o700
export const OWNER_ONLY_FILE_MODE = 0o600

async function tighten(path: string, mode: number): Promise<void> {
  try {
    await chmod(path, mode)
  } catch {}
}

export function tightenDirPermissions(dir: string): Promise<void> {
  return tighten(dir, OWNER_ONLY_DIR_MODE)
}

export function tightenFilePermissions(file: string): Promise<void> {
  return tighten(file, OWNER_ONLY_FILE_MODE)
}

export function tightenDirPermissionsSync(dir: string): void {
  try {
    chmodSync(dir, OWNER_ONLY_DIR_MODE)
  } catch {}
}

export function tightenFilePermissionsSync(file: string): void {
  try {
    chmodSync(file, OWNER_ONLY_FILE_MODE)
  } catch {}
}

export async function ensureOwnerOnlyDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: OWNER_ONLY_DIR_MODE })
  await tightenDirPermissions(dir)
}

export function ensureOwnerOnlyStateDir(homeDir: string): Promise<void> {
  return ensureOwnerOnlyDir(join(homeDir, ROVE_STATE_DIR_BASENAME))
}
