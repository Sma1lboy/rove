import { querySqlite } from "../sqlite-readonly.ts"
import { bobDbPath } from "../vendor-home.ts"

export async function bobQuery<T>(sql: string, params: readonly unknown[], home?: string): Promise<readonly T[]> {
  return querySqlite<T>(bobDbPath(home), sql, params)
}
