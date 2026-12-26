import { BridgeRequestError } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"

export class UploadProblem extends Error {
  constructor(
    readonly kind: "tooLarge" | "checksum",
    message?: string,
  ) {
    super(message ?? kind)
  }
}

export class UploadCanceled extends Error {
  constructor() {
    super("upload canceled")
  }
}

const FULL_DISK = /ENOSPC|no space left|disk full|quota exceeded/i
const NO_WRITE = /EACCES|EPERM|permission denied|EROFS|read-only file system/i
const WRONG_TYPE = /not a |not an |data is empty/i
const LOST_SESSION = /no such upload|the upload stands at/i

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export const isChecksumMismatch = (err: unknown): boolean =>
  err instanceof UploadProblem
    ? err.kind === "checksum"
    : err instanceof BridgeRequestError && err.code === "SHA_MISMATCH"

export const isLostSession = (err: unknown): boolean =>
  err instanceof BridgeRequestError && err.code === "BAD_ARGS" && LOST_SESSION.test(err.message)

export function isTerminalUploadError(err: unknown): boolean {
  if (err instanceof UploadProblem || err instanceof UploadCanceled) return true
  if (
    err instanceof BridgeRequestError &&
    (err.code === "TOO_LARGE" || err.code === "BAD_ARGS" || err.code === "SHA_MISMATCH")
  )
    return true
  const message = messageOf(err)
  return FULL_DISK.test(message) || NO_WRITE.test(message)
}

export function uploadErrorText(err: unknown, name: string): string {
  if (err instanceof UploadProblem) {
    if (err.kind === "tooLarge") return t("pages.attachTooLarge", { name })
    return t("attach.errorChecksum", { name })
  }
  if (err instanceof BridgeRequestError) {
    if (err.code === "TOO_LARGE") return t("pages.attachTooLarge", { name })
    if (err.code === "SHA_MISMATCH") return t("attach.errorChecksum", { name })
    if (err.code === "BAD_ARGS" && WRONG_TYPE.test(err.message)) return t("attach.errorType", { name })
  }
  const message = messageOf(err)
  if (FULL_DISK.test(message)) return t("attach.errorDiskFull", { name })
  if (NO_WRITE.test(message)) return t("attach.errorPermission", { name })
  if (WRONG_TYPE.test(message)) return t("attach.errorType", { name })
  return t("attach.error", { name, reason: message })
}
