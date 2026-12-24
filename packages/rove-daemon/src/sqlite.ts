export interface SqliteStatement {
  run(...params: unknown[]): unknown
  get(...params: unknown[]): unknown
  all(...params: unknown[]): unknown[]
}

export interface SqliteDatabase {
  exec(sql: string): unknown
  prepare(sql: string): SqliteStatement
  close(): void
}

export async function openSqlite(path: string): Promise<SqliteDatabase> {
  if (typeof Bun !== "undefined") {
    const { Database } = await import("bun:sqlite")
    return new Database(path, { create: true }) as unknown as SqliteDatabase
  }
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite")
  return new DatabaseSync(path) as unknown as SqliteDatabase
}
