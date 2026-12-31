import { appendInstallerDirs } from "@sma1lboy/rove-core/lib/node/process/installer-dirs.ts"
import { migrateRoveClientStateLayout } from "@sma1lboy/rove-core/state/layout-migration.ts"

export function prepareCliStateLayout(env: NodeJS.ProcessEnv = process.env): void {
  appendInstallerDirs(env)
  const result = migrateRoveClientStateLayout(env)
  for (const warning of result.warnings)
    console.error(
      `[rove] state migration will retry: ${warning}. Check the source/destination permissions, then relaunch Rove.`,
    )
}
