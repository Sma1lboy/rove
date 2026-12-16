export interface ReadOnlyDb {
  prepare(sql: string): { all(...params: unknown[]): unknown[] }
  close(): void
}

export async function openReadOnlySqlite(path: string): Promise<ReadOnlyDb | null> {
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

export async function querySqlite<T>(path: string, sql: string, params: readonly unknown[]): Promise<readonly T[]> {
  const db = await openReadOnlySqlite(path)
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
