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

export class UploadFailure extends Error {}

const FULL_DISK = /ENOSPC|no space left|disk full|quota exceeded/i
const NO_WRITE = /EACCES|EPERM|permission denied|EROFS|read-only file system/i
const WRONG_TYPE = /not a |not an |data is empty/i
const LOST_SESSION = /no such upload|the upload stands at/i
const NETWORK_CODES: Readonly<Record<string, true>> = {
  NOT_CONNECTED: true,
  NO_ANSWER: true,
  CUT_SHORT: true,
  TIMEOUT: true,
}
const NETWORK_RAW = /ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|network|offline|timed out|timeout|socket|fetch failed/i

export const MAX_OTHER_RETRIES = 2

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export const isChecksumMismatch = (err: unknown): boolean =>
  err instanceof UploadProblem
    ? err.kind === "checksum"
    : err instanceof BridgeRequestError && err.code === "SHA_MISMATCH"

export const isLostSession = (err: unknown): boolean =>
  err instanceof BridgeRequestError && err.code === "BAD_ARGS" && LOST_SESSION.test(err.message)

export function isNetworkUploadError(err: unknown): boolean {
  if (err instanceof BridgeRequestError) {
    if (err.code === "NOT_CONNECTED" && /signed out/i.test(err.message)) return false
    return NETWORK_CODES[err.code] === true
  }
  return NETWORK_RAW.test(messageOf(err))
}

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

export function canRetryUploadError(err: unknown): boolean {
  if (err instanceof UploadProblem) return err.kind !== "tooLarge"
  if (err instanceof BridgeRequestError) {
    if (err.code === "TOO_LARGE") return false
    if (err.code === "BAD_ARGS" && WRONG_TYPE.test(err.message)) return false
  }
  return !WRONG_TYPE.test(messageOf(err))
}

export function uploadErrorReason(err: unknown): string {
  if (err instanceof UploadProblem)
    return t(err.kind === "tooLarge" ? "attach.reasonTooLarge" : "attach.reasonChecksum")
  if (err instanceof BridgeRequestError) {
    if (err.code === "TOO_LARGE") return t("attach.reasonTooLarge")
    if (err.code === "SHA_MISMATCH") return t("attach.reasonChecksum")
    if (err.code === "BAD_ARGS" && WRONG_TYPE.test(err.message)) return t("attach.reasonType")
    if (err.code === "FORBIDDEN") return t("attach.reasonForbidden")
    if (err.code === "TASK_NOT_FOUND") return t("attach.reasonTaskNotFound")
    if (err.code === "INTERNAL") return t("attach.reasonInternal")
    if (err.code === "MACHINE_UNREACHABLE" || err.code === "MACHINE_NO_ANSWER") return t("attach.reasonRemote")
  }
  const message = messageOf(err)
  if (FULL_DISK.test(message)) return t("attach.reasonDiskFull")
  if (NO_WRITE.test(message)) return t("attach.reasonPermission")
  if (WRONG_TYPE.test(message)) return t("attach.reasonType")
  return t("attach.reason", { reason: message })
}

export function uploadErrorText(err: unknown, name: string): string {
  return t("attach.error", { name, reason: uploadErrorReason(err) })
}
