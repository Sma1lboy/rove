import { thrown, tooOld } from "@sma1lboy/rove-core/machines/failure.ts"
import { BridgeError } from "../../transport/protocol.ts"

const refusesOutside = (err: BridgeError): boolean =>
  (err.code === "BAD_FLAG" && err.message.startsWith("unknown flag --dir ")) ||
  (err.code === "BAD_ARGS" && err.message === "path must be relative to the worktree")

export const lacksFlag = (err: unknown, ...flags: readonly string[]): boolean =>
  err instanceof BridgeError &&
  err.code === "BAD_FLAG" &&
  flags.some((flag) => err.message.startsWith(`unknown flag --${flag} `))

export function machineTooOld(err: unknown): never {
  const machine = err instanceof BridgeError ? err.detail?.machine : undefined
  if (typeof machine !== "string") throw err
  const { code, message, data } = thrown(tooOld(machine))
  throw new BridgeError(code, message, data)
}

export function outsideOnOlderRove(err: unknown): never {
  if (!(err instanceof BridgeError && refusesOutside(err))) throw err
  machineTooOld(err)
}
