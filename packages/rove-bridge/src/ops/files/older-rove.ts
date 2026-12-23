import { thrown, tooOld } from "@sma1lboy/rove-core/machines/failure.ts"
import { BridgeError } from "../../transport/protocol.ts"

const refusesOutside = (err: BridgeError): boolean =>
  (err.code === "BAD_FLAG" && err.message.startsWith("unknown flag --dir ")) ||
  (err.code === "BAD_ARGS" && err.message === "path must be relative to the worktree")

export function outsideOnOlderRove(err: unknown): never {
  const machine = err instanceof BridgeError && refusesOutside(err) ? err.detail?.machine : undefined
  if (typeof machine !== "string") throw err
  const { code, message, data } = thrown(tooOld(machine))
  throw new BridgeError(code, message, data)
}
