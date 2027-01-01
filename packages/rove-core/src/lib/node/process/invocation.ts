import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { whichNow } from "@sma1lboy/rove-core/lib/node/process/which.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"

export function roveCliInvocation(options: { sameInstall?: boolean } = {}): string[] {
  const cliName = ROVE_PRODUCT_NAME
  const isBuilt = import.meta.url.endsWith(".js")
  if (options.sameInstall) {
    if (import.meta.url.includes("/$bunfs/") || import.meta.url.includes("B:\\~BUN")) return [process.execPath]
    if (isBuilt) return [process.execPath, fileURLToPath(new URL(`./${cliName}-run.js`, import.meta.url))]
  }
  if (isBuilt) return [cliName]
  return [process.execPath, "--conditions=browser", devCliEntry()]
}

export function roveHookInvocation(): string[] {
  if (import.meta.url.endsWith(".js")) return [ROVE_PRODUCT_NAME]
  if (whichNow(ROVE_PRODUCT_NAME)) return [ROVE_PRODUCT_NAME]
  return roveCliInvocation()
}

function devCliEntry(): string {
  return join(dirname(createRequire(import.meta.url).resolve("@sma1lboy/rove/package.json")), "src/cli/rove.ts")
}
