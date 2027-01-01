import type { GroupFault } from "../group.ts"

const AUTH =
  /not (logged|signed) in|please (run \/login|log ?in|sign in)|auth(entication)? (required|failed)|\b401 unauthori[sz]ed|invalid (api|x-api) key|(oauth )?token (has )?(expired|been revoked)/i

export function groupFault(err: unknown): GroupFault {
  const e = err as { killed?: boolean; signal?: string; name?: string; message?: string; declined?: boolean } | null
  if (e?.declined) return "declined"
  if (e?.killed && e.signal === "SIGTERM" && e.name !== "AbortError") return "timeout"
  return AUTH.test(e?.message ?? String(err)) ? "auth" : "engine"
}
