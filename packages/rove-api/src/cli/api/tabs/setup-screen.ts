import { engineSpec } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { detectEngineStatus } from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

export type EngineWait = "signIn" | "setup"

export function onSetupScreen(vendor: VendorId, tail: readonly string[]): boolean {
  return engineSpec(vendor).setupScreen?.test(tail.join("").replace(/\s/g, "")) === true
}

export async function engineWait(
  vendor: VendorId | undefined,
  terminal: { readonly live: boolean; readonly tail: readonly string[] } | undefined,
  detect: (vendor: VendorId) => Promise<{ readonly account: { readonly kind: string } | null }> = detectEngineStatus,
): Promise<EngineWait | undefined> {
  if (!vendor || !terminal?.live || !onSetupScreen(vendor, terminal.tail)) return undefined
  const account = await detect(vendor).then(
    (status) => status.account,
    () => null,
  )
  return account?.kind === "none" ? "signIn" : "setup"
}
