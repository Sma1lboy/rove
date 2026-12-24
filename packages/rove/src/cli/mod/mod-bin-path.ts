import { constants, accessSync, statSync } from "node:fs"
import { isAbsolute } from "node:path"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"

function isRunnableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function resolveModBinPath(
  argv = process.argv,
  moduleUrl = import.meta.url,
  platform: NodeJS.Platform = process.platform,
): string {
  if (moduleUrl.includes("/$bunfs/") || moduleUrl.includes("B:\\~BUN")) return process.execPath
  const entry = platform === "win32" ? argv[1]?.replace(/-run\.js$/, ".js") : argv[1]
  if (entry && isAbsolute(entry) && isRunnableFile(entry)) return entry
  return ROVE_PRODUCT_NAME
}
