export type ReleaseChannel = "latest" | "next" | "nightly"

export const RELEASE_CHANNELS: readonly ReleaseChannel[] = ["latest", "next", "nightly"]

export const DEFAULT_RELEASE_CHANNEL: ReleaseChannel = "latest"

export function channelFor(version: string): ReleaseChannel {
  const dash = version.indexOf("-")
  const tag = dash === -1 ? undefined : version.slice(dash + 1).split(".")[0]
  return tag === "nightly" || tag === "next" ? tag : DEFAULT_RELEASE_CHANNEL
}
