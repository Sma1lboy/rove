import { basename, dirname, join } from "node:path"

export const LEGACY_PRE_RENAME_RUNTIME_NAME = "kobe"

export const PRE_RENAME_VERSION_KEY = `${LEGACY_PRE_RENAME_RUNTIME_NAME}Version`

export function preRenameStateDir(home: string): string {
  return join(home, `.${LEGACY_PRE_RENAME_RUNTIME_NAME}`)
}

export function preRenameConfigDir(home: string): string {
  return join(home, ".config", LEGACY_PRE_RENAME_RUNTIME_NAME)
}

export function preRenameRuntimePaths(canonical: string): string[] {
  const name = basename(canonical)
  if (canonical.startsWith("\\\\.\\pipe\\rove-") && canonical.endsWith("-pty")) {
    return [canonical.replace("\\pipe\\rove-", `\\pipe\\${LEGACY_PRE_RENAME_RUNTIME_NAME}-`)]
  }
  if (/^rove(?:-[a-f0-9]{8})?-(?:pty|daemon)(?:-\d+)?\.sock$/.test(name) || name === "rove.sock") {
    return [join(dirname(canonical), name.replace(/^rove/, LEGACY_PRE_RENAME_RUNTIME_NAME))]
  }
  if (["pty.sock", "pty.pid", "daemon.sock", "daemon.pid"].includes(name) && basename(dirname(canonical)) === ".rove") {
    return [join(preRenameStateDir(dirname(dirname(canonical))), name)]
  }
  return []
}
