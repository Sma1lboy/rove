import { checkSpaceWrites, spaceBytes, spaceRoom } from "./space-rules.ts"
/**
 * A space's data kept in memory, for tests and for building a client before the daemon is there. It follows the
 * same rules as the daemon's store: one counter, whole batches, no write for an unchanged value.
 */
import {
  type SpaceActor,
  type SpaceCatchUp,
  type SpaceChange,
  SpaceError,
  type SpaceRow,
  type SpaceWrite,
} from "./space.ts"

const size = (key: string, value: unknown): number => key.length + spaceBytes(value)

export class MemorySpace {
  private rows = new Map<string, SpaceRow>()
  private log: SpaceChange[] = []
  private rev = 0
  private readonly listeners = new Set<(rev: number, changes: readonly SpaceChange[]) => void>()

  constructor(private readonly now: () => number = Date.now) {}

  open(since?: number): SpaceCatchUp {
    const oldest = this.log[0]?.rev ?? this.rev + 1
    if (since !== undefined && since <= this.rev && since >= oldest - 1)
      return { rev: this.rev, changes: this.log.filter((change) => change.rev > since) }
    return { rev: this.rev, snapshot: { rev: this.rev, rows: [...this.rows.values()] } }
  }

  write(raw: unknown, actor: SpaceActor): { rev: number; changes: readonly SpaceChange[] } {
    const writes = checkSpaceWrites(raw, actor)
    this.refuseStale(writes)
    const next = new Map(this.rows)
    const changes: SpaceChange[] = []
    let rev = this.rev
    for (const write of writes) {
      const was = next.get(write.key)
      const stamp = { by: actor.by, at: this.now() }
      if ("remove" in write) {
        if (!was) continue
        next.delete(write.key)
        changes.push({ key: write.key, removed: true, rev: ++rev, ...stamp })
      } else if (!was || JSON.stringify(was.value) !== JSON.stringify(write.value)) {
        const row: SpaceRow = { key: write.key, value: write.value, rev: ++rev, ...stamp }
        next.set(write.key, row)
        changes.push(row)
      }
    }
    const bytes = (rows: ReadonlyMap<string, SpaceRow>) => {
      let sum = 0
      for (const row of rows.values()) sum += size(row.key, row.value)
      return sum
    }
    const after = bytes(next)
    if (after > spaceRoom(actor) && after > bytes(this.rows)) throw new SpaceError("SPACE_FULL", "this space is full")
    this.rows = next
    this.rev = rev
    this.log.push(...changes)
    if (changes.length > 0) for (const listener of this.listeners) listener(rev, changes)
    return { rev, changes }
  }

  /** Forget all history up to and including `rev`, as the daemon does when it is full. */
  forget(rev: number): void {
    this.log = this.log.filter((change) => change.rev > rev)
  }

  on(listener: (rev: number, changes: readonly SpaceChange[]) => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private refuseStale(writes: readonly SpaceWrite[]): void {
    const moved = writes.filter((w) => w.ifRev !== undefined && (this.rows.get(w.key)?.rev ?? 0) !== w.ifRev)
    if (moved.length === 0) return
    const rows = moved.flatMap((w) => this.rows.get(w.key) ?? [])
    throw new SpaceError("SPACE_CONFLICT", `changed by somebody else: ${moved.map((w) => w.key).join(", ")}`, { rows })
  }
}
