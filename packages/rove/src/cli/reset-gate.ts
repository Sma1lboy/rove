import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { loadStateFile, patchStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { BREAKING_VERSIONS, CURRENT_VERSION, compareSemver } from "@sma1lboy/rove-core/version.ts"

export const LAST_RUN_VERSION_KEY = "app.lastRunVersion"

export function resetGateBlockers(
  lastRun: unknown,
  current: string = CURRENT_VERSION,
  breaking: readonly string[] = BREAKING_VERSIONS,
): string[] {
  if (typeof lastRun !== "string" || lastRun.length === 0) return []
  const [lo, hi] = compareSemver(lastRun, current) <= 0 ? [lastRun, current] : [current, lastRun]
  return breaking.filter((b) => compareSemver(b, lo) > 0 && compareSemver(b, hi) <= 0)
}

export function enforceResetGate(): void {
  const cliName = ROVE_PRODUCT_NAME
  const lastRun = loadStateFile()[LAST_RUN_VERSION_KEY]
  const blockers = resetGateBlockers(lastRun)
  if (blockers.length > 0) {
    const from = typeof lastRun === "string" ? lastRun : "unknown"
    console.error(
      [
        `${cliName} ${CURRENT_VERSION}: cannot start — version ${blockers.join(", ")} introduced breaking changes`,
        `(last run: ${from}). Your daemon/session state may be incompatible.`,
        "",
        "Run:",
        `  ${cliName} reset          # stop daemon + PTY host + sessions (tasks kept)`,
        `  ${cliName} reset --hard   # additionally wipe the task index + UI state`,
        "",
        "Then relaunch Rove. Worktrees are never touched.",
      ].join("\n"),
    )
    process.exit(1)
  }
  if (lastRun !== CURRENT_VERSION) stampResetGate()
}

export function stampResetGate(): void {
  try {
    patchStateFile({ [LAST_RUN_VERSION_KEY]: CURRENT_VERSION })
  } catch {}
}
