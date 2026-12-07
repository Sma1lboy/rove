import type { EngineQuotaAccount, EngineQuotaUsage } from "@sma1lboy/rove-daemon/daemon/contracts"
import type { VendorId } from "../types/vendor.ts"
import { listProfilesForVendor } from "./profiles.ts"
import { engineEntry } from "./registry.ts"

async function directLabel(vendor: VendorId): Promise<string> {
  const status = await engineEntry(vendor)
    .detectAccount?.()
    .catch(() => null)
  const email = (status?.account as { email?: unknown } | undefined)?.email
  return typeof email === "string" ? email : ""
}

export async function collectQuotaUsage(vendor: VendorId): Promise<EngineQuotaUsage | null> {
  const probe = engineEntry(vendor).quotaUsage
  if (!probe) return null
  const profiles = listProfilesForVendor(vendor).filter((profile) => profile.dir)
  const [direct, ...rest] = await Promise.all([
    probe().catch(() => null),
    ...profiles.map((profile) => probe(profile.dir).catch(() => null)),
  ])
  const accounts: EngineQuotaAccount[] = []
  if (direct) {
    accounts.push({
      id: "direct",
      label: await directLabel(vendor),
      source: "direct",
      active: true,
      windows: direct.windows,
      capturedAt: direct.capturedAt,
    })
  }
  profiles.forEach((profile, i) => {
    const usage = rest[i]
    if (!usage) return
    accounts.push({
      id: `profile:${profile.name}`,
      label: profile.name,
      source: "profile",
      windows: usage.windows,
      capturedAt: usage.capturedAt,
    })
  })
  const newest = accounts[0]
  if (!newest) return null
  return { windows: direct?.windows ?? [], capturedAt: direct?.capturedAt ?? newest.capturedAt, accounts }
}
