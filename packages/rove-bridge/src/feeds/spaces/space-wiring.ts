import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import { GUEST_CHANNELS, type GuestNews } from "../../auth/spaces/guest-view.ts"
import { SPACE_FEED_CHANNELS, type SpaceFeed, spaceFeedOn } from "../../ops/spaces/space-feed.ts"
import { SpacePresence } from "./space-presence.ts"

export const SPACE_CHANNELS = [...new Set([...SPACE_FEED_CHANNELS, ...GUEST_CHANNELS])]

export interface SpaceWiring {
  readonly spaces: SpacePresence
  readonly spaceFeed: SpaceFeed
  resync(): Promise<void>
}

export function wireSpaces(client: DaemonRpcClient & Pick<RoveDaemonClient, "onChannel">): SpaceWiring {
  const spaces = new SpacePresence(client)
  client.onChannel("space.ask", (ask) => void spaces.asked(ask))
  for (const channel of GUEST_CHANNELS) client.onChannel(channel, (said) => spaces.hear({ channel, said } as GuestNews))
  const spaceFeed = spaceFeedOn(client)
  return {
    spaces,
    spaceFeed,
    resync() {
      void spaces.announce()
      return spaceFeed.resync()
    },
  }
}
