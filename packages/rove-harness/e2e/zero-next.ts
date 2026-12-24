import { existsSync, readFileSync, writeFileSync } from "node:fs"

const DONE = "/tmp/walk-zeroed"

export function zeroNext(what: string, times = 1): void {
  writeFileSync(DONE, "")
  writeFileSync("/tmp/walk-zero", `${times} ${what}`)
}
export const zeroed = (): number => (existsSync(DONE) ? readFileSync(DONE, "utf8").split("\n").length - 1 : 0)
