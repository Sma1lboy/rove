import { existsSync } from "node:fs"
import { join } from "node:path"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { setRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { insideEngineSession } from "@sma1lboy/rove-daemon/daemon/runtime/daemon-core.ts"
import { resolveModBinPath } from "./mod/mod-bin-path.ts"

function webRoot(): string | null {
  const candidates = [join(import.meta.dir, "..", "web"), join(import.meta.dir, "..", "..", "..", "rove-web", "dist")]
  return candidates.find((dir) => existsSync(join(dir, "index.html"))) ?? null
}

export async function runWebSubcommand(args: readonly string[]): Promise<void> {
  const { WebServiceUsageError, webServiceCommand } = await import("./daemon/web-service.ts")
  try {
    if (await webServiceCommand(args)) return
  } catch (err) {
    console.error(`${ROVE_PRODUCT_NAME} --web: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(err instanceof WebServiceUsageError ? 2 : 1)
  }
  const root = webRoot()
  if (!root) {
    console.error(
      `${ROVE_PRODUCT_NAME} --web: the browser client is not in this build. From a checkout, run \`bun --filter rove-web build\` first; the npm package ships it in dist/web.`,
    )
    process.exit(1)
  }
  if (insideEngineSession()) setRoveEnv("NO_LEAD", "1")
  const [{ runBridge, stdinLeaseEnv }, { followDaemon, joinDaemon }] = await Promise.all([
    import("rove-bridge"),
    import("./daemon/front-end.ts"),
  ])
  await runBridge(args, {
    name: `${ROVE_PRODUCT_NAME} --web`,
    web: { root },
    modBinPath: resolveModBinPath(),
    joinDaemon: async (say) => {
      await followDaemon(stdinLeaseEnv())
      await joinDaemon(say)
    },
  })
}
