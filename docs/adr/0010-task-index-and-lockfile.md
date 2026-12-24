# ADR 0010 — Task index persistence and lockfile

- Status: accepted
- Date: 2026-12-01

## Context

`packages/rove-core/src/orchestrator/index/` owns the persisted task index (`tasks.json`), cross-process locking, schema coercion, crash recovery, and ULID generation. These rules were comments in that code until ADR 0004 moved them here.

## Decision

### Lockfile (`lockfile.ts`, `store-codec.ts`)

The implementation lives in `packages/rove-daemon/src/daemon/infra/lockfile.ts` so daemon stores (`pty-exit-store.ts`) can take it without importing `rove-core`; `rove-core/src/orchestrator/index/lockfile.ts` re-exports it.

1. `acquire` and `acquireSync` write `pid:token` to a private sidecar file and `link` it into place. A plain write leaves an empty-file window that another caller reads as stale and steals; `parseInt` still extracts the PID so older builds and bare-PID lockfiles stay compatible.
2. Each lock holds a random token so two stores in the same process are distinct holders. `release` and `releaseSync` unlink only while the file bytes still match the caller's token, or a release after a forced takeover would unlock a rival's critical section.
3. Stale-lock takeover inside async `acquire` deletes the judged lock with the synchronous `removeStaleLock`, never async `release`. An `await` between reading and unlinking let a rival finish a takeover in between (measured: 2–5 double owners per 20 rounds at N=50 concurrent acquires).
4. `acquireSync` waits with `Atomics.wait` in `sleepSync` instead of a busy spin, and throws `LockfileError` after `timeoutMs` (default 5 s). Blocking callers (such as worktree pre-trust on a render path) treat that as "skip the write" rather than stalling launch.
5. `acquireWithRetry` in `store-codec.ts` owns the async wait loop (`LOCK_RETRY_DELAY_MS = 25`, `LOCK_MAX_WAIT_MS = 5_000`), while `acquire` rejects at once on a live holder. Holds last milliseconds, so past 5 s the error propagates instead of blocking a UI thread.

### Persistence and read-merge-write (`store.ts`, `store-codec.ts`)

6. `TaskIndexStore` falls back to `ROVE_HOME_DIR` before OS home when `homeDir` is omitted. Isolation recipes and `openLocalOrchestrator` construct the store with no options and rely on that variable.
7. `save` serializes on `saveChain`, snapshots `dirtyIds` and `removedIds` before awaiting `acquireWithRetry`, and clears only the snapshotted ids after rename. In-process mutations queued while a write is in flight keep their own dirty flags and save.
8. `doSave` writes compact JSON (pretty-printing tripled file size) to a per-save `<path>.<pid>.<ulid>.tmp` file with mode `0o600`, fsyncs, and renames. A shared `.tmp` path lets a second writer clobber the first if exclusion breaks, and `0o600` protects user prose and repo paths. Changes made while a write is waiting or running share the next one, and each is reported only once that write is on disk. After taking the lock, the file is read again unless its device, inode, size, mtime and ctime (nanoseconds) are those of our own last write. A session's text is remembered by its object, which is never edited in place. When a write fails, every change in it fails and is undone newest first; an undo that a newer, still queued change covers waits for that one.
9. `save` never lets a post-rename failure reject: `release` errors are logged and swallowed, and listeners are notified after the lock is released. Rejecting after rename would make `saveOrRollback` undo a change already on disk, and notifying inside the lock would let a slow listener hold other writers.
10. `saveOrRollback` reverts a failed cache mutation by object identity and re-notifies only when it actually reverted. A newer mutation that replaced or removed the entry owns that id and its own save; without rollback, a failed create stays dirty and writes out on the next unrelated save.
11. `mergeTasksWithDisk` merges per task id: dirty ids win last-write-wins, a deletion (`removedIds` or a peer tombstone) beats any concurrent edit because ULIDs are never reused, untouched entries missing from disk stay gone, and peer creates append after our cache order.
12. `TOMBSTONE_TTL_MS` is 30 days so a deletion outlives any live writer's dirty reference without unbounded file growth. After a write, `doSave` folds in peer creates and evicts only peer-tombstoned ids so a create queued during the write survives.
13. `remove` returns a boolean instead of throwing on an unknown id, because a daemon replaying a queued deletion after restart treats an already-gone row as success. On write failure it deletes the pending tombstone too, or a later unrelated save would finish the rejected delete.

### Recovery and row coercion (`store-codec.ts`, `store-codec-rows.ts`, `store.ts`)

14. `readableLegacyIndexPath` stops falling back to legacy `~/.rove/tasks.json` once the daemon migration marker exists. Reading that frozen snapshot afterwards resurrects deleted tasks after Reset UI state or on the next read-merge-write.
15. `recoverIndexFromDisk` and `readDiskIndex` copy corrupt JSON or a manifest outside `SUPPORTED_VERSIONS` aside via `backupCorruptManifest` before returning empty, and log via `warnManifestRecovery` to both stderr and the manifest home's client log. The next save replaces the file, and OpenTUI's alternate screen hides `console.warn`.
16. Every optional field on `Task` must be listed in `coerceTask` (`store-codec-rows.ts`), or it writes fine and vanishes on the next daemon restart. Unknown workspace backend ids drop to the default implied by `kind`, bad entries in `extraRepos` or `sessionPrs` drop individually without dropping the row, and `coerceTaskRef` drops self-references that would hide a row from tree walks.
17. `TaskIndexStore.load` moves directory sessions whose path is the user's home directory to `noProject: true` (`ungroupHomeDir`), so a dotfiles repo at `~` never becomes a project header.

### ULIDs (`ulid.ts`)

18. `ulid` encodes a 48-bit millisecond timestamp and an 80-bit random tail in Crockford base32 (`ALPHABET`), and stays monotonic when the clock does not advance or steps backward by holding `lastTime` and incrementing the random tail. The task index relies on `Task.id` sorting lexically by creation order.

## Consequences

POSIX has no unlink-if-unchanged, so `removeStaleLock` does its read and unlink while holding a claim lock named after the stale token (`<lock>.stale-<hash>`). A process paused between the two used to delete the lock a rival had just taken, and both held it. Tokens are never reused, so once the claim is free the read shows whether the stale lock is still there. A claim whose holder was killed is itself a stale lock and is taken over the same way. `socket-guard.ts` uses the same function. `forceTakeover` of a live holder is still two steps against that holder's own release. `tryAcquireSpawnLock` still checks age and unlinks in two steps; the daemon home lease keeps a second daemon from serving.
