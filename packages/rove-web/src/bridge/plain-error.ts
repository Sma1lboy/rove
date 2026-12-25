import { t } from "../i18n/index.ts"

const CAUSES = [
  [/\bENOSPC\b|no space left on device/i, "connect.diskFull"],
  [/\b(?:EACCES|EPERM)\b/, "connect.noPermission"],
  [/\bEROFS\b/, "connect.readOnlyDisk"],
] as const

export function plainError(message: string): string {
  const cause = CAUSES.find(([pattern]) => pattern.test(message))
  return cause ? t(cause[1], { detail: message.split("\n")[0] ?? message }) : message
}
