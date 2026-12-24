import type { SpaceBy, SpaceRun, SpaceRunState } from "@sma1lboy/rove-mod-sdk/contract"
import type { SqliteStatement } from "../../sqlite.ts"

export const RUN_SCHEMA = `
CREATE TABLE IF NOT EXISTS runs (
  n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, job TEXT NOT NULL, who TEXT NOT NULL,
  state TEXT NOT NULL, session TEXT, error TEXT, at INTEGER NOT NULL, source TEXT, ask TEXT NOT NULL, gate TEXT,
  began INTEGER
);
CREATE TABLE IF NOT EXISTS allowed (job TEXT PRIMARY KEY, terms TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, own TEXT);
`

const RUNS_KEPT = 200
const RUNS_SHOWN = 50
const HOUR_MS = 60 * 60 * 1000

export interface RunAsk {
  readonly label: string
  readonly repo: string
  readonly session: "own" | "new"
  readonly prompt: string
}

interface RunRecord {
  readonly id: string
  readonly job: string
  readonly who: string
  readonly state: SpaceRunState
  readonly session: string | null
  readonly error: string | null
  readonly at: number
  readonly ask: string
  readonly gate: string | null
  readonly began: number | null
}

export interface KeptRun {
  readonly run: SpaceRun
  readonly ask: RunAsk
  readonly gate: string | null
  readonly began: number | null
}

const kept = ({ id, job, who, state, session, error, at, ask, gate, began }: RunRecord): KeptRun => ({
  run: {
    id,
    job,
    by: JSON.parse(who) as SpaceBy,
    state,
    ...(session === null ? {} : { session }),
    ...(error === null ? {} : { error }),
    at,
  },
  ask: JSON.parse(ask) as RunAsk,
  gate,
  began,
})

export class RunTable {
  constructor(
    private readonly sql: (text: string) => SqliteStatement,
    private readonly now: () => number,
  ) {}

  add(run: SpaceRun, ask: RunAsk, source: string | null): void {
    this.sql("INSERT INTO runs (id, job, who, state, at, source, ask) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      run.id,
      run.job,
      JSON.stringify(run.by),
      run.state,
      run.at,
      source,
      JSON.stringify(ask),
    )
    this.sql(
      `DELETE FROM runs WHERE state NOT IN ('waiting', 'started')
       AND at <= ? AND n <= (SELECT n FROM runs ORDER BY n DESC LIMIT 1 OFFSET ${RUNS_KEPT})`,
    ).run(this.now() - HOUR_MS)
  }

  get(id: string): KeptRun | undefined {
    const record = this.sql("SELECT * FROM runs WHERE id = ?").get(id) as RunRecord | null | undefined
    return record ? kept(record) : undefined
  }

  recent(): SpaceRun[] {
    const records = this.sql(`SELECT * FROM runs ORDER BY n DESC LIMIT ${RUNS_SHOWN}`).all() as RunRecord[]
    return records.map((record) => kept(record).run)
  }

  unfinished(): KeptRun[] {
    const records = this.sql("SELECT * FROM runs WHERE state IN ('waiting', 'started') ORDER BY n").all() as RunRecord[]
    return records.map(kept)
  }

  countOf(source: string): number {
    const counted = this.sql(
      "SELECT COUNT(*) AS n FROM runs WHERE source = ? AND (state = 'waiting' OR (state = 'started' AND at > ?))",
    ).get(source, this.now() - HOUR_MS) as { n: number }
    return counted.n
  }

  msUntilNextStart(source: string, perHour: number): number {
    const since = this.now() - HOUR_MS
    const row = this.sql(
      `SELECT at FROM runs WHERE source = ? AND state NOT IN ('waiting', 'declined') AND at > ?
       ORDER BY at DESC LIMIT 1 OFFSET ?`,
    ).get(source, since, perHour - 1) as { at: number } | null | undefined
    return row ? row.at - since : 0
  }

  move(id: string, from: SpaceRunState, to: SpaceRunState, error?: string): SpaceRun | undefined {
    if (this.get(id)?.run.state !== from) return undefined
    this.sql("UPDATE runs SET state = ?, error = ? WHERE id = ?").run(to, error ?? null, id)
    return this.get(id)?.run
  }

  setGate(id: string, gate: string): void {
    this.sql("UPDATE runs SET gate = ? WHERE id = ?").run(gate, id)
  }

  setSession(id: string, session: string): SpaceRun | undefined {
    this.sql("UPDATE runs SET session = ? WHERE id = ?").run(session, id)
    return this.get(id)?.run
  }

  setBegan(id: string, at: number): void {
    this.sql("UPDATE runs SET began = ? WHERE id = ?").run(at, id)
  }

  allowedTerms(job: string): string | undefined {
    const row = this.sql("SELECT terms FROM allowed WHERE job = ?").get(job) as { terms: string } | null | undefined
    return row?.terms
  }

  allow(job: string, terms: string | null): void {
    if (terms === null) this.sql("DELETE FROM allowed WHERE job = ?").run(job)
    else this.sql("INSERT OR REPLACE INTO allowed (job, terms) VALUES (?, ?)").run(job, terms)
  }

  sessions(): ReadonlySet<string> {
    return new Set((this.sql("SELECT id FROM sessions").all() as { id: string }[]).map(({ id }) => id))
  }

  ownSession(repo: string): string | undefined {
    const row = this.sql("SELECT id FROM sessions WHERE own = ?").get(repo) as { id: string } | null | undefined
    return row?.id
  }

  addSession(id: string, own: string | null): void {
    if (own !== null) this.sql("UPDATE sessions SET own = NULL WHERE own = ?").run(own)
    this.sql("INSERT OR REPLACE INTO sessions (id, own) VALUES (?, ?)").run(id, own)
  }

  forget(): void {
    this.sql("DELETE FROM runs").run()
    this.sql("DELETE FROM sessions").run()
  }
}
