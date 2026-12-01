import { bobDbPath } from "../vendor-home.ts"

interface ReadOnlyDb {
  prepare(sql: string): { all(...params: unknown[]): unknown[] }
  close(): void
}

async function openReadOnly(path: string): Promise<ReadOnlyDb | null> {
  try {
    if (typeof Bun !== "undefined") {
      const { Database } = await import("bun:sqlite")
      return new Database(path, { readonly: true }) as unknown as ReadOnlyDb
    }
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite")
    return new DatabaseSync(path, { readOnly: true }) as unknown as ReadOnlyDb
  } catch {
    return null
  }
}

export async function bobQuery<T>(sql: string, params: readonly unknown[], home?: string): Promise<readonly T[]> {
  const db = await openReadOnly(bobDbPath(home))
  if (!db) return []
  try {
    return db.prepare(sql).all(...params) as T[]
  } catch {
    return []
  } finally {
    try {
      db.close()
    } catch {}
  }
}
