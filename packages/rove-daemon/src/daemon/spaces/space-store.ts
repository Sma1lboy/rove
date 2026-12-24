import { mkdirSync } from "node:fs"
import { join } from "node:path"
import {
  SPACE_LIMITS,
  type SpaceActor,
  type SpaceBy,
  type SpaceCatchUp,
  type SpaceChange,
  SpaceError,
  type SpaceJson,
  type SpaceRow,
  type SpaceWrite,
  checkSpaceWrites,
  spaceBytes,
  spaceRoom,
} from "@sma1lboy/rove-mod-sdk/contract"
import { type SqliteDatabase, type SqliteStatement, openSqlite } from "../../sqlite.ts"
import { OWNER_ONLY_DIR_MODE, tightenDirPermissionsSync, tightenFilePermissionsSync } from "../infra/owner-only.ts"
import { RUN_SCHEMA, RunTable } from "./run-table.ts"
import { SharedMark } from "./shared-mark.ts"

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS current (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, rev INTEGER NOT NULL, who TEXT NOT NULL, at INTEGER NOT NULL,
  bytes INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS history (
  rev INTEGER PRIMARY KEY, key TEXT NOT NULL, old TEXT, who TEXT NOT NULL, at INTEGER NOT NULL, bytes INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS versions (
  version INTEGER PRIMARY KEY, at INTEGER NOT NULL, good INTEGER NOT NULL, rev INTEGER NOT NULL,
  bytes INTEGER NOT NULL, hash TEXT NOT NULL, files TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS counters (id INTEGER PRIMARY KEY CHECK (id = 0), rev INTEGER NOT NULL, history INTEGER NOT NULL);
INSERT OR IGNORE INTO counters VALUES (0, 0, 0);
${RUN_SCHEMA}`

const HISTORY_ROW_BYTES = 64

interface CurrentRecord {
  readonly key: string
  readonly value: string
  readonly rev: number
  readonly who: string
  readonly at: number
}

export interface VersionRecord {
  readonly version: number
  readonly at: number
  readonly good: boolean
  readonly rev: number
  readonly bytes: number
  readonly hash: string
  readonly files: Readonly<Record<string, number>>
}

export interface Written {
  readonly rev: number
  readonly changes: readonly SpaceChange[]
}

export interface SpaceStoreLimits {
  readonly historyBytes: number
  readonly historyMs: number
}

const rowOf = ({ key, value, rev, who, at }: CurrentRecord): SpaceRow => ({
  key,
  value: JSON.parse(value) as SpaceJson,
  rev,
  by: JSON.parse(who) as SpaceBy,
  at,
})

export class SpaceStore {
  private readonly statements = new Map<string, SqliteStatement>()
  private readonly mark: SharedMark
  readonly runs: RunTable

  private constructor(
    private readonly db: SqliteDatabase,
    dir: string,
    private readonly now: () => number,
    private readonly limits: SpaceStoreLimits,
  ) {
    this.mark = new SharedMark(dir)
    this.runs = new RunTable((text) => this.sql(text), now)
  }

  static async open(
    dir: string,
    now: () => number = Date.now,
    limits: SpaceStoreLimits = SPACE_LIMITS,
  ): Promise<SpaceStore> {
    mkdirSync(dir, { recursive: true, mode: OWNER_ONLY_DIR_MODE })
    tightenDirPermissionsSync(dir)
    const path = join(dir, "data.db")
    const db = await openSqlite(path)
    try {
      tightenFilePermissionsSync(path)
      db.exec(SCHEMA)
    } catch (err) {
      db.close()
      throw err
    }
    return new SpaceStore(db, dir, now, limits)
  }

  close(): void {
    this.db.close()
  }

  private sql(text: string): SqliteStatement {
    let statement = this.statements.get(text)
    if (!statement) {
      statement = this.db.prepare(text)
      this.statements.set(text, statement)
    }
    return statement
  }

  private one<T>(text: string, ...params: unknown[]): T | undefined {
    return (this.sql(text).get(...params) ?? undefined) as T | undefined
  }

  private together<T>(run: () => T): T {
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const done = run()
      this.db.exec("COMMIT")
      return done
    } catch (err) {
      this.db.exec("ROLLBACK")
      throw err
    }
  }

  get rev(): number {
    return this.one<{ rev: number }>("SELECT rev FROM counters")?.rev ?? 0
  }

  get reachesBackTo(): number {
    const oldest = this.one<{ rev: number }>("SELECT rev FROM history ORDER BY rev LIMIT 1")
    return oldest ? oldest.rev - 1 : this.rev
  }

  private rows(): SpaceRow[] {
    return (this.sql("SELECT * FROM current ORDER BY rev").all() as CurrentRecord[]).map(rowOf)
  }

  open(since?: number): SpaceCatchUp {
    const rev = this.rev
    if (since === undefined || since > rev || since < this.reachesBackTo)
      return { rev, snapshot: { rev, rows: this.rows() } }
    const changed = this.sql(
      `SELECT h.key, h.rev, h.who, h.at, c.value FROM (SELECT key, MAX(rev) AS rev FROM history WHERE rev > ? GROUP BY key) l
       JOIN history h ON h.rev = l.rev LEFT JOIN current c ON c.key = h.key ORDER BY h.rev`,
    ).all(since) as (Omit<CurrentRecord, "value"> & { value: string | null })[]
    return {
      rev,
      changes: changed.map(({ value, ...record }) =>
        value === null
          ? {
              key: record.key,
              removed: true,
              rev: record.rev,
              by: JSON.parse(record.who) as SpaceBy,
              at: record.at,
            }
          : rowOf({ ...record, value }),
      ),
    }
  }

  write(raw: unknown, actor: SpaceActor): Written {
    const writes = checkSpaceWrites(raw, actor)
    if (actor.role !== "owner" || actor.by.kind === "guest") this.markShared()
    return this.together(() => {
      this.refuseStale(writes)
      const before = this.used()
      const written = this.apply(writes, actor.by)
      const after = this.used()
      if (after > spaceRoom(actor) && after > before) throw new SpaceError("SPACE_FULL", "this space is full")
      this.forgetOld()
      return written
    })
  }

  private used(): number {
    return this.one<{ bytes: number }>("SELECT COALESCE(SUM(bytes), 0) AS bytes FROM current")?.bytes ?? 0
  }

  private current(key: string): CurrentRecord | undefined {
    return this.one<CurrentRecord>("SELECT * FROM current WHERE key = ?", key)
  }

  private refuseStale(writes: readonly SpaceWrite[]): void {
    const moved = writes.filter((w) => w.ifRev !== undefined && (this.current(w.key)?.rev ?? 0) !== w.ifRev)
    if (moved.length === 0) return
    const rows = moved.flatMap((w) => this.current(w.key) ?? []).map(rowOf)
    throw new SpaceError("SPACE_CONFLICT", `changed by somebody else: ${moved.map((w) => w.key).join(", ")}`, { rows })
  }

  private apply(writes: readonly SpaceWrite[], by: SpaceBy): Written {
    const at = this.now()
    const who = JSON.stringify(by)
    const changes: SpaceChange[] = []
    let rev = this.rev
    let added = 0
    for (const write of writes) {
      const was = this.current(write.key)
      const value = "remove" in write ? null : JSON.stringify(write.value)
      if (value === (was?.value ?? null)) continue
      rev++
      if ("remove" in write) {
        this.sql("DELETE FROM current WHERE key = ?").run(write.key)
        changes.push({ key: write.key, removed: true, rev, by, at })
      } else {
        this.sql("INSERT OR REPLACE INTO current (key, value, rev, who, at, bytes) VALUES (?, ?, ?, ?, ?, ?)").run(
          write.key,
          value,
          rev,
          who,
          at,
          write.key.length + spaceBytes(write.value),
        )
        changes.push({ key: write.key, value: write.value, rev, by, at })
      }
      const bytes = Buffer.byteLength(write.key + who + (was?.value ?? "")) + HISTORY_ROW_BYTES
      this.sql("INSERT INTO history (rev, key, old, who, at, bytes) VALUES (?, ?, ?, ?, ?, ?)").run(
        rev,
        write.key,
        was?.value ?? null,
        who,
        at,
        bytes,
      )
      added += bytes
    }
    if (changes.length > 0) this.sql("UPDATE counters SET rev = ?, history = history + ?").run(rev, added)
    return { rev, changes }
  }

  private forgetOld(): void {
    const recent = this.one<{ rev: number }>(
      "SELECT rev FROM history WHERE at >= ? ORDER BY rev LIMIT 1",
      this.now() - this.limits.historyMs,
    )
    this.forgetBefore(recent?.rev ?? this.rev + 1)
    for (;;) {
      const over =
        (this.one<{ history: number }>("SELECT history FROM counters")?.history ?? 0) - this.limits.historyBytes
      if (over <= 0) return
      const oldest = this.sql("SELECT rev, bytes FROM history ORDER BY rev LIMIT 200").all() as {
        rev: number
        bytes: number
      }[]
      if (oldest.length === 0) {
        this.sql("UPDATE counters SET history = 0").run()
        return
      }
      let freed = 0
      const last = oldest.find((row) => {
        freed += row.bytes
        return freed >= over
      })
      this.forgetBefore(((last ?? oldest[oldest.length - 1])?.rev ?? this.rev) + 1)
    }
  }

  private forgetBefore(rev: number): void {
    const gone = this.one<{ bytes: number }>("SELECT COALESCE(SUM(bytes), 0) AS bytes FROM history WHERE rev < ?", rev)
    if (!gone?.bytes) return
    this.sql("DELETE FROM history WHERE rev < ?").run(rev)
    this.sql("UPDATE counters SET history = history - ?").run(gone.bytes)
  }

  goBackTo(rev: number, by: SpaceBy): Written {
    if (rev < this.reachesBackTo || rev > this.rev)
      throw new SpaceError("SPACE_NO_VERSION", "the data from then is gone; only the page can go back")
    return this.together(() => {
      const then = this.sql(
        "SELECT h.key, h.old FROM (SELECT MIN(rev) AS rev FROM history WHERE rev > ? GROUP BY key) f JOIN history h ON h.rev = f.rev",
      ).all(rev) as { key: string; old: string | null }[]
      const written = this.apply(
        then.map(({ key, old }) =>
          old === null ? { key, remove: true as const } : { key, value: JSON.parse(old) as SpaceJson },
        ),
        by,
      )
      this.forgetOld()
      return written
    })
  }

  get shared(): boolean {
    return this.mark.set
  }

  markShared(): void {
    if (this.mark.set) return
    this.mark.put(
      this.rows().map(({ key, value }) => ({ key, value })),
      this.now(),
    )
  }

  clearShared(to: "before" | "empty", by: SpaceBy): Written {
    if (!this.mark.set) return { rev: this.rev, changes: [] }
    const kept = to === "empty" ? [] : this.mark.before()
    if (!kept) throw new SpaceError("SPACE_NO_COPY", "the copy from before sharing is gone or cannot be read")
    const stay = new Set(kept.map((row) => row.key))
    const written = this.together(() => {
      const removed = this.rows().flatMap(({ key }) => (stay.has(key) ? [] : [{ key, remove: true as const }]))
      const done = this.apply([...removed, ...kept], by)
      this.forgetBefore(this.rev + 1)
      this.runs.forget()
      return done
    })
    this.mark.remove()
    return written
  }

  versions(): VersionRecord[] {
    return (
      this.sql("SELECT * FROM versions ORDER BY version DESC").all() as (Omit<VersionRecord, "good" | "files"> & {
        good: number
        files: string
      })[]
    ).map((row) => ({ ...row, good: row.good === 1, files: JSON.parse(row.files) as VersionRecord["files"] }))
  }

  addVersion(v: VersionRecord): void {
    this.sql("INSERT INTO versions (version, at, good, rev, bytes, hash, files) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      v.version,
      v.at,
      v.good ? 1 : 0,
      v.rev,
      v.bytes,
      v.hash,
      JSON.stringify(v.files),
    )
  }

  markGood(version: number): void {
    this.sql("UPDATE versions SET good = 1 WHERE version = ?").run(version)
  }

  dropVersion(version: number): void {
    this.sql("DELETE FROM versions WHERE version = ?").run(version)
  }
}
