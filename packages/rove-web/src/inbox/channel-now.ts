import type { InboxChannelRow } from "rove-bridge/protocol"

export function channelNow(
  channels: readonly InboxChannelRow[],
  ref: { readonly id: string; readonly createdAt?: string },
  at?: string,
): InboxChannelRow | null {
  const c = channels.find((row) => row.id === ref.id)
  if (!c) return null
  if (ref.createdAt) return c.createdAt === ref.createdAt ? c : null
  const t = at ? Date.parse(at) : Number.NaN
  return t >= Date.parse(c.createdAt) ? c : null
}
