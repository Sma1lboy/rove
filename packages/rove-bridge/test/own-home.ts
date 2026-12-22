import { afterEach, beforeEach } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

export function ownHome(): void {
  let before: string | undefined
  beforeEach(() => {
    before = process.env.ROVE_HOME_DIR
    process.env.ROVE_HOME_DIR = mkdtempSync(join(tmpdir(), "rove-bridge-home-"))
  })
  afterEach(() => {
    if (before === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
    else process.env.ROVE_HOME_DIR = before
  })
}
