import { migrateRoveClientStateLayout } from "@sma1lboy/rove-core/state/layout-migration.ts"

export function prepareCliStateLayout(env: NodeJS.ProcessEnv = process.env): void {
  const result = migrateRoveClientStateLayout(env)
  for (const warning of result.warnings)
    console.error(
      `[rove] state migration will retry: ${warning}. Check the source/destination permissions, then relaunch Rove.`,
    )
}
