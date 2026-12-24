import { spawnSync } from "node:child_process"
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

export function execTempDir(prefix: string): string {
  for (const base of [tmpdir(), "/tmp", "/var/tmp"]) {
    const dir = realpathSync(mkdtempSync(join(base, prefix)))
    const probe = join(dir, "probe")
    writeFileSync(probe, "#!/bin/sh\nexit 0\n", { mode: 0o755 })
    const runs = process.platform === "win32" || spawnSync(probe).status === 0
    rmSync(probe)
    if (runs) return dir
    rmSync(dir, { recursive: true })
  }
  throw new Error("no temporary folder allows running a script")
}
