import { bobDbPath } from "../../core/vendor-home.ts"
import { querySqlite } from "../../history/sqlite-readonly.ts"

export async function bobQuery<T>(sql: string, params: readonly unknown[], home?: string): Promise<readonly T[]> {
  return querySqlite<T>(bobDbPath(home), sql, params)
}
