/**
 * What a space's page and Rove say to each other. The page sits two sandboxed frames deep. A script Rove puts in
 * front of it makes a `MessageChannel`, sends `SpaceHello` with one port to `parent.parent`, and keeps the other.
 * Rove takes a port only from the frame it opened for this space, once. After that both sides speak only here.
 *
 * Rove answers nothing it did not read field by field: a `by`, a role or a `confirmed` in a page's message is
 * dropped. The page holds its own copy of the rows, so `data.get`, `data.list` and `data.on` need no message.
 */
import type {
  SpaceBy,
  SpaceChange,
  SpaceErrorCode,
  SpaceJobView,
  SpaceRole,
  SpaceRow,
  SpaceRun,
  SpaceSession,
  SpaceWrite,
} from "./space.ts"

export const SPACE_PAGE_PROTOCOL = 1

export interface SpaceHello {
  readonly rove: "space"
  readonly hello: typeof SPACE_PAGE_PROTOCOL
}

export interface SpaceMe {
  readonly id: string
  readonly name: string
  readonly role: SpaceRole
}

export interface SpaceTheme {
  readonly mode: "light" | "dark"
  /** Colour names from Rove's theme to CSS colours. */
  readonly colors: Readonly<Record<string, string>>
}

/** Page to Rove. A message with an `id` gets one `reply`. */
export type SpacePageMessage =
  /** `keep`: Rove holds the writes in the browser until the daemon has them, and answers only then. */
  | { readonly type: "write"; readonly id: number; readonly writes: readonly SpaceWrite[]; readonly keep?: true }
  | {
      readonly type: "run"
      readonly id: number
      readonly job: string
      readonly params: Readonly<Record<string, unknown>>
    }
  /** A session id (owner only) or an https address. Rove shows an address and opens it when pressed. */
  | { readonly type: "open"; readonly id: number; readonly target: string }
  /** The page's scripts ran to the end of loading. */
  | { readonly type: "loaded" }
  | { readonly type: "error"; readonly message: string }
  /** One of the `keys` from `start` was pressed and the page did not take it. */
  | { readonly type: "key"; readonly chord: string }
  /** Someone is typing in the page: a new version waits until this has been quiet for 3 seconds. */
  | { readonly type: "typing" }

export type SpaceReply =
  | { readonly type: "reply"; readonly id: number; readonly ok: true; readonly result: unknown }
  | {
      readonly type: "reply"
      readonly id: number
      readonly ok: false
      readonly code: SpaceErrorCode | "OFFLINE" | "FAILED"
      readonly message: string
      readonly data?: Readonly<Record<string, unknown>>
    }

/** Rove to page. `start` is first and comes once; `rows` replaces everything after a gap Rove could not fill. */
export type SpacePageEvent =
  | {
      readonly type: "start"
      readonly me: SpaceMe
      readonly rev: number
      readonly rows: readonly SpaceRow[]
      readonly sessions: readonly SpaceSession[]
      readonly runs: readonly SpaceRun[]
      readonly jobs: readonly SpaceJobView[]
      readonly theme: SpaceTheme
      /** The session this page was opened for, by id. */
      readonly session: string | null
      /** Rove's own shortcuts that still work while the page has the keyboard. */
      readonly keys: readonly string[]
    }
  | { readonly type: "changes"; readonly rev: number; readonly changes: readonly SpaceChange[] }
  | { readonly type: "rows"; readonly rev: number; readonly rows: readonly SpaceRow[] }
  | { readonly type: "sessions"; readonly sessions: readonly SpaceSession[] }
  | { readonly type: "run"; readonly run: SpaceRun }
  | { readonly type: "theme"; readonly theme: SpaceTheme }
  | { readonly type: "online"; readonly online: boolean }

/**
 * `keep`: no answer until it is saved. Rove holds the write in this browser and sends it again after a lost connection,
 * a reload or a closed page, and says so above the page when it cannot be saved. The newest one for a key wins. Not
 * together with `ifRev`.
 */
export interface SpaceKeep {
  readonly keep?: boolean
}

/** `window.rove` inside a space's page: all of it. */
export interface SpaceApi {
  /** Resolves once `me`, the data and the sessions are there. */
  readonly ready: Promise<void>
  readonly me: SpaceMe
  /**
   * The session this page is shown above, and null when it is opened on its own. It stays the same as long as the page
   * is open: another session gets a page of its own.
   */
  readonly session: { readonly id: string } | null
  readonly data: {
    get(key: string): SpaceRow | undefined
    list(prefix?: string): readonly SpaceRow[]
    set(key: string, value: unknown, options?: SpaceKeep & { readonly ifRev?: number }): Promise<SpaceRow>
    remove(key: string, options?: SpaceKeep & { readonly ifRev?: number }): Promise<void>
    /** Up to 100 keys at once: all of them land, or none. */
    write(
      writes: readonly (
        | { readonly key: string; readonly value: unknown }
        | { readonly key: string; readonly remove: true }
      )[],
      options?: SpaceKeep,
    ): Promise<readonly SpaceChange[]>
    /** Reads, changes, writes back; starts over when somebody else got there first. */
    update(key: string, change: (value: unknown) => unknown): Promise<SpaceRow>
    /** Called once now and again after every change under `prefix`. Returns "stop". */
    on(prefix: string, listener: (rows: readonly SpaceRow[]) => void): () => void
  }
  readonly sessions: {
    list(): readonly SpaceSession[]
    on(listener: (sessions: readonly SpaceSession[]) => void): () => void
  }
  readonly jobs: readonly SpaceJobView[]
  /** `declined`: the owner closed the line that asked. */
  run(
    job: string,
    params?: Readonly<Record<string, unknown>>,
  ): Promise<{ readonly state: "started" | "waiting"; readonly run: SpaceRun } | { readonly state: "declined" }>
  readonly runs: { on(listener: (runs: readonly SpaceRun[]) => void): () => void }
  open(target: string): Promise<void>
  readonly theme: SpaceTheme & { on(listener: (theme: SpaceTheme) => void): () => void }
}

export type { SpaceBy }
