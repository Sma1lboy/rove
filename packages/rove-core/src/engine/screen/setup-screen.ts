import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { engineSpec } from "../core/engine-spec.ts"
import { detectEngineStatus } from "../routing/engine-status.ts"

export type EngineWait = "signIn" | "setup"

const packed = (tail: readonly string[]): string => tail.join("").replace(/\s/g, "")

export function onSetupScreen(vendor: VendorId, tail: readonly string[]): boolean {
  return engineSpec(vendor).setupScreen?.test(packed(tail)) === true
}

export function asksTrust(vendor: VendorId | undefined, tail: readonly string[]): boolean {
  return vendor !== undefined && engineSpec(vendor).trustScreen?.test(packed(tail)) === true
}

export async function engineWait(
  vendor: VendorId | undefined,
  terminal: { readonly live: boolean; readonly tail: readonly string[] } | undefined,
  detect: (vendor: VendorId) => Promise<{ readonly account: { readonly kind: string } | null }> = detectEngineStatus,
): Promise<EngineWait | undefined> {
  if (!vendor || !terminal?.live || !onSetupScreen(vendor, terminal.tail)) return undefined
  if (asksTrust(vendor, terminal.tail)) return "setup"
  const account = await detect(vendor).then(
    (status) => status.account,
    () => null,
  )
  return account?.kind === "none" ? "signIn" : "setup"
}
