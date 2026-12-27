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

const UNREADABLE = "rove:unreadable"

export const unreadableRow = (pids: readonly number[]): ProcRow => ({
  pid: 0,
  ppid: 0,
  args: [UNREADABLE, ...pids].join(" "),
})

export const isUnreadable = (rows: readonly ProcRow[], pid: number): boolean =>
  rows.some((row) => row.args.startsWith(`${UNREADABLE} `) && row.args.split(" ").includes(String(pid)))

export function serializeProcRows(rows: readonly ProcRow[]): string {
  return rows.map((r) => `${r.pid} ${r.ppid} ${r.args.replace(/[\r\n\u2028\u2029]/g, " ")}`).join("\n")
}
