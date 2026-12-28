/**
 * A space: a web page a mod brings, with its own row in the sidebar, data the daemon keeps, and links other
 * people can come in through. This file is the one contract the daemon, the bridge, the web page and the CLI
 * share. The rules that act on it are in `space-rules.ts`, the messages a page exchanges with Rove in
 * `space-page.ts`.
 *
 * A space is named `<mod id>/<space id>` everywhere outside its manifest.
 */

export const SPACE_LIMITS = {
  /** One value, as JSON in UTF-8. */
  valueBytes: 32 * 1024,
  /** All current values and their keys. */
  dataBytes: 5 * 1024 * 1024,
  /** A guest's write is refused once it would leave the current data above this; the rest is the owner's. */
  guestDataBytes: 4 * 1024 * 1024,
  /** Writes in one request; they land together or not at all. */
  batch: 100,
  /** History goes, oldest first, past either of these. Current values are kept apart and never go with it. */
  historyBytes: 100 * 1024 * 1024,
  historyMs: 30 * 24 * 60 * 60 * 1000,
  /** One version of the page's folder, and all kept versions together. */
  pageFiles: 60,
  pageBytes: 20 * 1024 * 1024,
  versionsBytes: 200 * 1024 * 1024,
  versionsKept: 20,
  /** What a guest may write. Counted by the bridge; past any of these the write is refused, never queued. */
  guestWritesPerSecond: 5,
  linkWritesPerSecond: 20,
  linkWritesPerHour: 3000,
  linkBytesPerDay: 20 * 1024 * 1024,
  /** Counted for each write of a batch on top of its key and value, so many small ones are not free. */
  writeOverheadBytes: 200,
  /** New visitor numbers one link gives out. Coming back with a ticket is not counted. */
  linkJoinsPerHour: 300,
  /** Runs one link may have unfinished: waiting for the owner, or going. */
  linkRunsWaiting: 5,
  /** Sessions one link may set to work in an hour through jobs the owner let guests press without asking. */
  linkRunsPerHour: 30,
  /** A link nobody opened for this long stops working. */
  linkIdleMs: 30 * 24 * 60 * 60 * 1000,
  spacesPerMod: 8,
  jobs: 20,
  params: 10,
  title: 80,
  personName: 40,
  freeText: 2000,
  patternText: 64,
  /** Fixed text: what a guest may send without the owner looking. A version or a branch, not a sentence. */
  fixedText: 32,
  fixedWords: 4,
} as const

export const SPACE_LOCAL_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
export const SPACE_REF = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}\/[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
export const SPACE_KEY = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/
/** Keys for outside data (npm, CI). Only a mod's own process and agents write them, never a page. */
export const SPACE_EXTERNAL_PREFIX = "ext/"

export type SpaceJson = null | boolean | number | string | readonly SpaceJson[] | { readonly [key: string]: SpaceJson }

/**
 * Who wrote or pressed. The bridge fills it from the connection and the CLI from its environment; one sent by a
 * page is dropped. Once a space was shared for operating, `owner` only means "from the owner's page": a guest's
 * text may have run there as a script. Show it, never decide by it.
 * Guests get only `kind`, with an empty `id` and `name`, for the owner and for an agent whose session is not among
 * the `sessions` the space shows. A run's `session` is left out for them the same way.
 */
export interface SpaceBy {
  readonly kind: "owner" | "guest" | "agent" | "mod"
  /** Device, `<link id>#<visitor number>`, session id or mod id. */
  readonly id: string
  readonly name: string
}

export const SPACE_ROLES = ["view", "operate", "owner"] as const
export type SpaceRole = (typeof SPACE_ROLES)[number]
export type SpaceLinkRole = Exclude<SpaceRole, "owner">

/** What the bridge or the CLI vouches for on every request to the daemon. */
export interface SpaceActor {
  readonly role: SpaceRole
  readonly by: SpaceBy
}

/** One current value. `rev` is the space's one counter: every write that changes something takes the next. */
export interface SpaceRow {
  readonly key: string
  readonly value: SpaceJson
  readonly rev: number
  readonly by: SpaceBy
  readonly at: number
}
export interface SpaceRemoved {
  readonly key: string
  readonly removed: true
  readonly rev: number
  readonly by: SpaceBy
  readonly at: number
}
export type SpaceChange = SpaceRow | SpaceRemoved

/** `ifRev`: only when the key's row still has this rev; 0 means "only when there is no such key". */
export type SpaceWrite =
  | { readonly key: string; readonly value: SpaceJson; readonly ifRev?: number }
  | { readonly key: string; readonly remove: true; readonly ifRev?: number }

export type SpaceParam =
  /**
   * Fixed text when its `pattern` names the characters it takes, and free text without one or with a wide one
   * (`.+`, `[^x]*`, `\p{L}+`). Fixed text is a short token of ASCII letters, digits and `. _ / + @ # : -`, whatever
   * the pattern says. A job with free text can never be opened to guests.
   */
  | { readonly type: "text"; readonly pattern?: string; readonly max?: number; readonly label?: string }
  | { readonly type: "number"; readonly min?: number; readonly max?: number; readonly label?: string }
  | { readonly type: "choice"; readonly options: readonly string[]; readonly label?: string }
  /** The id of a session this space can see. */
  | { readonly type: "session"; readonly label?: string }

/** A button that sets a session to work, `[[spaces.jobs]]`. Only a declared one can be pressed. */
export interface SpaceJob {
  readonly id: string
  readonly label: string
  readonly repo: string
  /** `own`: always the space's one session. `new`: a fresh one every press. */
  readonly session: "own" | "new"
  /** `{name}` is replaced by the checked parameter of that name, and by nothing else. */
  readonly prompt: string
  readonly params: Readonly<Record<string, SpaceParam>>
}

/** `own`: sessions this space started. `repo:<absolute path>`: that workspace's. `all`: every one. */
export type SpaceSessionScope = "own" | "all" | `repo:${string}`

/** `sidebar`: a row there. `chat`: offered above a session's chat. Either, or both. */
export const SPACE_PLACEMENTS = ["sidebar", "chat"] as const
export type SpacePlacement = (typeof SPACE_PLACEMENTS)[number]

/** One `[[spaces]]` entry of `rove-mod.toml`. */
export interface SpaceDeclaration {
  readonly id: string
  readonly title: string
  /** A Rove icon name, or an svg file inside the mod. */
  readonly icon?: string
  /** Folder inside the mod; the page is its `index.html`. */
  readonly dir: string
  readonly sessions: SpaceSessionScope
  /** Left out: only `sidebar`. */
  readonly placement?: readonly SpacePlacement[]
  readonly jobs: readonly SpaceJob[]
}

/** What the page and other people are told about a job: no prompt and no path. */
export interface SpaceJobView {
  readonly id: string
  readonly label: string
  readonly params: Readonly<Record<string, SpaceParam>>
  /** The owner let guests press it without asking. */
  readonly allowed: boolean
}

export interface SpaceInfo {
  readonly space: string
  readonly title: string
  readonly icon?: { readonly name: string } | { readonly svg: string }
  /** As declared in the manifest; left out: only `sidebar`. */
  readonly placement?: readonly SpacePlacement[]
  /** Newest version of the page, and the newest one an owner's client opened without an error; 0 means none. */
  readonly version: number
  readonly good: number
  /** Was ever shared for operating, and not cleared since. Unreadable counts as true. */
  readonly shared: boolean
  /** Why it cannot be opened: a missing `index.html`, a folder that is too large. */
  readonly error?: string
}

/** A session as a page sees it: never a path, a branch, a message or terminal text. */
export interface SpaceSession {
  readonly id: string
  readonly title: string
  readonly status: string
  readonly working: boolean
  readonly pr?: {
    readonly number: number
    readonly state: string
    readonly checks?: "passing" | "failing" | "pending"
  }
}

/**
 * `waiting` for the owner; `started` once Rove took it, where `session` follows as soon as there is one; `done` when
 * the session's turn ended. `error` is a fixed sentence without paths, fit for a guest.
 */
export type SpaceRunState = "waiting" | "started" | "done" | "failed" | "declined"
export interface SpaceRun {
  readonly id: string
  readonly job: string
  readonly by: SpaceBy
  readonly state: SpaceRunState
  readonly session?: string
  readonly error?: string
  readonly at: number
}

export interface SpaceVersion {
  readonly version: number
  readonly at: number
  readonly good: boolean
  /** Data rev when this version appeared. Absent once history no longer reaches back: only the page can go back. */
  readonly rev?: number
}

export interface SpaceLink {
  readonly id: string
  readonly space: string
  readonly role: SpaceLinkRole
  readonly createdAt: number
  readonly openedAt: number | null
}

export interface SpaceSnapshot {
  readonly rev: number
  readonly rows: readonly SpaceRow[]
}
/** `changes` when the daemon still has everything after `since`, otherwise a whole `snapshot`. */
export type SpaceCatchUp =
  | { readonly rev: number; readonly changes: readonly SpaceChange[] }
  | { readonly rev: number; readonly snapshot: SpaceSnapshot }

/**
 * Where a paired device reaches this computer: the relay's `origin`, and an `id` that tells this computer from
 * others on the same relay. `id` is the first 12 hex digits of the SHA-256 of the relay's pairing code, which is
 * 32 random bytes; the code itself, a token or the short code people type never goes here.
 */
export interface SpaceRelay {
  readonly origin: string
  readonly id: string
}

/**
 * Requests to the daemon. The bridge serves ops of the same names to browsers; it sets `actor` itself and
 * refuses what `spaceMay` does not allow before it asks the daemon, which checks again. The daemon refuses all of
 * them from another machine.
 */
export interface SpaceRequests {
  /**
   * `web`: where the web page answers on this computer, while a bridge is connected. `relay`: that
   * bridge's relay while it runs. Only a device already paired with this computer can open a space there: its
   * address is not a link to share.
   */
  "space.list": { in: Record<string, never>; out: { spaces: readonly SpaceInfo[]; web?: string; relay?: SpaceRelay } }
  "space.open": {
    in: { space: string; actor: SpaceActor; since?: number }
    out: {
      info: SpaceInfo
      data: SpaceCatchUp
      sessions: readonly SpaceSession[]
      runs: readonly SpaceRun[]
      jobs: readonly SpaceJobView[]
    }
  }
  /** One file of one kept version. `path` is relative to the page's folder, `index.html` for the page itself. */
  "space.file": {
    in: { space: string; actor: SpaceActor; version: number; path: string }
    out: { size: number; base64: string }
  }
  "space.write": {
    in: { space: string; actor: SpaceActor; writes: readonly SpaceWrite[] }
    out: { rev: number; changes: readonly SpaceChange[] }
  }
  /**
   * `confirmed` is set by Rove's own line outside the page, never from what the page sent. The daemon takes it only
   * from the connection a bridge sent `space.links` on.
   */
  "space.run": {
    in: {
      space: string
      actor: SpaceActor
      job: string
      params: Readonly<Record<string, unknown>>
      confirmed?: boolean
    }
    out: SpaceRunReply
  }
  /** How a version loaded. Only an owner's report can make it `good`. */
  "space.report": {
    in: { space: string; actor: SpaceActor; version: number; ok: boolean; errors: readonly string[] }
    out: Record<string, never>
  }
  /** Ask one attached owner client to load the newest version out of sight. `clients` 0: nobody could look. */
  "space.check": {
    in: { space: string; actor: SpaceActor }
    out: { version: number; clients: number; ok: boolean; errors: readonly string[] }
  }
  "space.versions": { in: { space: string; actor: SpaceActor }; out: { versions: readonly SpaceVersion[] } }
  "space.restore": {
    in: { space: string; actor: SpaceActor; version: number; data?: boolean }
    out: { version: number; rev: number }
  }
  /**
   * Let guests press a job without asking, or stop that. Refused for a job with free text. Like `confirmed`, `allowed:
   * true` is only taken from a bridge's own connection, and a page's message can never ask for it.
   */
  "space.allow": {
    in: { space: string; actor: SpaceActor; job: string; allowed: boolean }
    out: { jobs: readonly SpaceJobView[] }
  }
  /**
   * How a bridge says it is there: its local address and its whole set of live links. Sent every time it connects,
   * with no links too, before a new link works, and after one ends. It holds as long as the connection it came on,
   * so it goes over the one the bridge stays subscribed on. The first `operate` link marks the space as shared and
   * keeps a copy of its data from before. `sharing`: this bridge is the one that makes and ends links, which only
   * one of several on a computer can be; sent again when that changes. `relay`: the bridge's relay while it runs.
   * Sent again when that changes; left out, the daemon forgets the old one.
   */
  "space.links": {
    in: {
      bridge: string
      web: string
      relay?: SpaceRelay
      sharing: boolean
      links: readonly { id: string; space: string; role: SpaceLinkRole }[]
    }
    out: Record<string, never>
  }
  /**
   * The bridge's own link ops for the CLI, which only talks to the daemon. The daemon passes them to one bridge as
   * `space.ask` and gives back its `space.answer`; with no bridge connected they fail with `SPACE_NO_WEB`.
   */
  "space.share": SpaceRelayed<"space.share">
  "space.unshare": SpaceRelayed<"space.unshare">
  "space.links.list": SpaceRelayed<"space.links.list">
  "space.answer": {
    in: { bridge: string; id: string; out?: unknown; error?: { message: string; data?: unknown } }
    out: Record<string, never>
  }
  /**
   * Take the shared mark off: `before` puts the data back to the copy, `empty` removes all of it. Refused while an
   * `operate` link lives. `before` fails with `SPACE_NO_COPY` when the copy is gone, and the mark stays.
   */
  "space.clearShared": {
    in: { space: string; actor: SpaceActor; to: "before" | "empty" }
    out: { rev: number }
  }
}
export type SpaceRequestName = keyof SpaceRequests

export type SpaceAskOp = "space.share" | "space.unshare" | "space.links.list"
type SpaceRelayed<Op extends SpaceAskOp> = {
  in: SpaceLinkOps[Op]["in"] & { actor: SpaceActor }
  out: SpaceLinkOps[Op]["out"]
}

export type SpaceRunReply =
  | { readonly state: "started" | "waiting"; readonly run: SpaceRun }
  /**
   * Nothing ran. Rove shows outside the page what would: the `job` as declared now, the checked `params` and the filled
   * `prompt`, and asks again with `confirmed`. `mayAllow`: may offer `space.allow` too.
   */
  | {
      readonly state: "confirm"
      readonly job: SpaceJobView
      readonly prompt: string
      readonly params: Readonly<Record<string, string | number>>
      readonly mayAllow: boolean
    }

/** Ops only the bridge has: the links themselves. Owner only. */
export interface SpaceLinkOps {
  "space.close": { in: { space: string }; out: Record<string, never> }
  "space.links.list": { in: { space: string }; out: { links: readonly SpaceLink[] } }
  /** `url` is shown once. A second link of the same role replaces the first. */
  "space.share": { in: { space: string; role: SpaceLinkRole }; out: { link: SpaceLink; url: string } }
  "space.unshare": { in: { space: string; role: SpaceLinkRole }; out: { stopped: boolean } }
}

/** What `hello` says in a link's room, so the page knows it was opened through one. */
export interface SpaceRoomHello {
  readonly space: { readonly space: string; readonly role: SpaceLinkRole }
}

/**
 * Requests only a link's room answers; the bridge never passes them to the daemon. In a room a change above 64 KB
 * comes as the event `space.again` without data: open the space again with the last `rev`.
 */
export interface SpaceRoomOps {
  /**
   * Says who is there. Needed once on every connection before `space.write` and `space.run`. With the `ticket` from
   * an earlier answer of the same link the visitor keeps their number; without one they are somebody new.
   */
  "space.join": {
    in: { name: string; ticket?: string }
    out: { me: { id: string; name: string; role: SpaceLinkRole }; ticket: string }
  }
  /**
   * An answer to `space.open` or `space.file` has arrived; `id` is that request's. Send it for every such answer.
   * Further reads wait while 1 MB of one visitor has no receipt, or 3 MB of the link that is younger than ten
   * seconds. An answer without one for a minute, and a minute more for every 8 MB in it, sends the visitor away with
   * 1012. An id can be used again after its receipt. Receipts are the guest's own word: they only pace, never allow.
   */
  "space.got": { in: { id: number }; out: Record<string, never> }
}

/**
 * Broadcasts from the daemon. The bridge passes on only what a connection has open. A new subscriber is sent the
 * last `spaces`; the others are never replayed.
 */
export interface SpaceChannels {
  spaces: { readonly spaces: readonly SpaceInfo[] }
  "space.data": { readonly space: string; readonly rev: number; readonly changes: readonly SpaceChange[] }
  "space.sessions": { readonly space: string; readonly sessions: readonly SpaceSession[] }
  "space.runs": { readonly space: string; readonly run: SpaceRun }
  "space.check": { readonly space: string; readonly version: number }
  /** Sent only to the bridge it names, on the connection its `space.links` came on. */
  "space.ask": {
    readonly bridge: string
    readonly id: string
    readonly op: SpaceAskOp
    readonly in: { readonly space: string; readonly role?: SpaceLinkRole }
  }
}

export const SPACE_ERROR_CODES = [
  "SPACE_NOT_FOUND",
  "SPACE_FORBIDDEN",
  /** `data.rows`: the keys that moved, as they are now. A key that is not listed is not there any more. */
  "SPACE_CONFLICT",
  "SPACE_BAD_WRITE",
  "SPACE_FULL",
  /** A guest wrote too fast, or a job that needs no asking was pressed too often; `data.retryMs`. */
  "SPACE_SLOW_DOWN",
  "SPACE_BAD_PARAMS",
  "SPACE_RUNS_WAITING",
  "SPACE_LINK_OPEN",
  "SPACE_NO_COPY",
  "SPACE_NO_VERSION",
  /** No bridge is connected: the web page is not running. */
  "SPACE_NO_WEB",
] as const
export type SpaceErrorCode = (typeof SPACE_ERROR_CODES)[number]

export class SpaceError extends Error {
  readonly code: SpaceErrorCode
  readonly data: Readonly<Record<string, unknown>>
  constructor(code: SpaceErrorCode, message: string, data: Readonly<Record<string, unknown>> = {}) {
    super(message)
    this.name = "SpaceError"
    this.code = code
    this.data = { ...data, code }
  }
}

/** The daemon socket carries an error's name, message and `data`, so the code travels in `data`. */
export function spaceErrorOf(err: unknown): SpaceError | null {
  if (err instanceof SpaceError) return err
  const data = (err as { data?: unknown } | null | undefined)?.data as Record<string, unknown> | null | undefined
  const code = SPACE_ERROR_CODES.find((known) => known === data?.code)
  if (!code) return null
  return new SpaceError(code, err instanceof Error ? err.message : code, data ?? {})
}
