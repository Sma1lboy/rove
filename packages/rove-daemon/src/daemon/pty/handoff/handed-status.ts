import { type ProgramStatusEvent, parseProgramStatusEvent } from "../../activity/program-status-event.ts"
import { createOscSignals, scanOscSignals } from "../osc-signals.ts"
import type { PtySessionState } from "../pty-host-types.ts"

const STATUS_QUERY = "\x1b]7501;?"

export function handedStatus(
  record: { readonly key: string; readonly generation: string; readonly programStatusEvent?: ProgramStatusEvent },
  ring: Buffer,
): Pick<PtySessionState, "oscSignals" | "programStatusEvent"> {
  const at = Date.now()
  const oscSignals = createOscSignals()
  scanOscSignals(oscSignals, ring.subarray(Math.max(0, ring.lastIndexOf(STATUS_QUERY))), at)
  const sent = parseProgramStatusEvent(record.programStatusEvent)
  if (sent) {
    oscSignals.records.delete("")
    if (sent.status) oscSignals.records.set("", sent.status)
    return { oscSignals, programStatusEvent: sent }
  }
  const status = oscSignals.records.get("")
  if (!status) return { oscSignals }
  const { key, generation } = record
  return { oscSignals, programStatusEvent: { key, generation, revision: 1, at, status, guessed: true } }
}
