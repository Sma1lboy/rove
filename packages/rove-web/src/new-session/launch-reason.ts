import { t } from "../i18n/index.ts"

const CAUSES = [
  [/no space left|disk is full|ENOSPC/i, "launch.cause.diskFull"],
  [/repository .*not found|does not exist|returned error: 404|could not read username/i, "launch.cause.notFound"],
  [/could not read password|authentication failed|permission denied|returned error: 403/i, "launch.cause.noAccess"],
] as const

export function launchReason(error: string): { readonly short: string; readonly raw?: string } {
  const raw = error.replace(/^[A-Z][A-Z0-9_]+: /, "").trim()
  const cause = CAUSES.find(([pattern]) => pattern.test(raw))
  const short = cause ? t(cause[1]) : (raw.split("\n")[0] ?? raw)
  return raw === short ? { short } : { short, raw }
}
