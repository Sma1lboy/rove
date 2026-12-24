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
  | { readonly type: "write"; readonly id: number; readonly writes: readonly SpaceWrite[] }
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
    }
  | { readonly type: "changes"; readonly rev: number; readonly changes: readonly SpaceChange[] }
  | { readonly type: "rows"; readonly rev: number; readonly rows: readonly SpaceRow[] }
  | { readonly type: "sessions"; readonly sessions: readonly SpaceSession[] }
  | { readonly type: "run"; readonly run: SpaceRun }
  | { readonly type: "theme"; readonly theme: SpaceTheme }
  | { readonly type: "online"; readonly online: boolean }

/** `window.rove` inside a space's page: all of it. */
export interface SpaceApi {
  /** Resolves once `me`, the data and the sessions are there. */
  readonly ready: Promise<void>
  readonly me: SpaceMe
  readonly data: {
    get(key: string): SpaceRow | undefined
    list(prefix?: string): readonly SpaceRow[]
    set(key: string, value: unknown, options?: { readonly ifRev?: number }): Promise<SpaceRow>
    remove(key: string, options?: { readonly ifRev?: number }): Promise<void>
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
