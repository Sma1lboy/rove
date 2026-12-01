export type ProcRow = {
  readonly pid: number
  readonly ppid: number
  readonly args: string
}

export class PsProbeUnavailableError extends Error {
  constructor(reason: string) {
    super(`process probe unavailable: ${reason}`)
    this.name = "PsProbeUnavailableError"
  }
}

export function serializeProcRows(rows: readonly ProcRow[]): string {
  return rows.map((r) => `${r.pid} ${r.ppid} ${r.args.replace(/[\r\n\u2028\u2029]/g, " ")}`).join("\n")
}
