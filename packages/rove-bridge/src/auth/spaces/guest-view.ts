import type { SpaceBy, SpaceChannels, SpaceInfo, SpaceRequests, SpaceRun } from "@sma1lboy/rove-mod-sdk/contract"

export const GUEST_CHANNELS = ["spaces", "space.data", "space.sessions", "space.runs"] as const
export type GuestChannel = (typeof GUEST_CHANNELS)[number]
export type GuestNews = {
  [Name in GuestChannel]: { readonly channel: Name; readonly said: SpaceChannels[Name] }
}[GuestChannel]
type Sessions = ReadonlySet<string>

const infoFor = ({ error: _error, ...info }: SpaceInfo): SpaceInfo => ({ ...info, version: info.good })

function byFor(by: SpaceBy, sessions: Sessions): SpaceBy {
  const known = by.kind === "guest" || by.kind === "mod" || (by.kind === "agent" && sessions.has(by.id))
  return known ? by : { kind: by.kind, id: "", name: "" }
}

export const signedFor = <T extends { readonly by: SpaceBy }>(said: readonly T[], sessions: Sessions): T[] =>
  said.map((one) => ({ ...one, by: byFor(one.by, sessions) }))

export const runFor = ({ error: _error, session, ...run }: SpaceRun, sessions: Sessions): SpaceRun => ({
  ...run,
  ...(session !== undefined && sessions.has(session) ? { session } : {}),
  by: byFor(run.by, sessions),
})

export function openedFor(opened: SpaceRequests["space.open"]["out"]): SpaceRequests["space.open"]["out"] {
  const { data } = opened
  const sessions = new Set(opened.sessions.map(({ id }) => id))
  return {
    info: infoFor(opened.info),
    data:
      "changes" in data
        ? { rev: data.rev, changes: signedFor(data.changes, sessions) }
        : { rev: data.rev, snapshot: { rev: data.snapshot.rev, rows: signedFor(data.snapshot.rows, sessions) } },
    sessions: opened.sessions,
    runs: opened.runs.map((run) => runFor(run, sessions)),
    jobs: opened.jobs,
  }
}

export function newsFor(space: string, { channel, said }: GuestNews, sessions: Sessions): unknown {
  if (channel === "spaces") return { spaces: said.spaces.filter((info) => info.space === space).map(infoFor) }
  if (said.space !== space) return undefined
  if (channel === "space.runs") return { space, run: runFor(said.run, sessions) }
  return channel === "space.data" ? { ...said, changes: signedFor(said.changes, sessions) } : said
}
