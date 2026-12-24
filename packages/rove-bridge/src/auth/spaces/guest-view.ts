import type { SpaceChannels, SpaceInfo, SpaceRequests, SpaceRun } from "@sma1lboy/rove-mod-sdk/contract"

export const GUEST_CHANNELS = ["spaces", "space.data", "space.sessions", "space.runs"] as const
export type GuestChannel = (typeof GUEST_CHANNELS)[number]
export type GuestNews = {
  [Name in GuestChannel]: { readonly channel: Name; readonly said: SpaceChannels[Name] }
}[GuestChannel]

const infoFor = ({ error: _error, ...info }: SpaceInfo): SpaceInfo => ({ ...info, version: info.good })
const runFor = ({ error: _error, ...run }: SpaceRun): SpaceRun => run

export const openedFor = (opened: SpaceRequests["space.open"]["out"]): SpaceRequests["space.open"]["out"] => ({
  info: infoFor(opened.info),
  data: opened.data,
  sessions: opened.sessions,
  runs: opened.runs.map(runFor),
  jobs: opened.jobs,
})

export function newsFor(space: string, { channel, said }: GuestNews): unknown {
  if (channel === "spaces") return { spaces: said.spaces.filter((info) => info.space === space).map(infoFor) }
  if (said.space !== space) return undefined
  return channel === "space.runs" ? { space, run: runFor(said.run) } : said
}
