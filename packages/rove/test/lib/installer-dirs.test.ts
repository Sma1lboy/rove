import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { INSTALLER_PATH, appendInstallerDirs } from "@sma1lboy/rove-core/lib/node/process/installer-dirs.ts"
import { describe, expect, it } from "vitest"

describe.skipIf(process.platform === "win32")("where vendors' installers put a program", () => {
  it("is searched last, once, in Rove and in the shells it starts, before the folder exists", () => {
    const home = mkdtempSync(join(tmpdir(), "rove-installer-"))
    try {
      const env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin" }
      appendInstallerDirs(env, home, "darwin")
      appendInstallerDirs(env, home, "darwin")
      expect(env.PATH).toBe(`/usr/bin:/bin:${home}/.local/bin:${home}/.kimi-code/bin`)
      const bin = join(home, ".local", "bin")
      mkdirSync(bin, { recursive: true })
      writeFileSync(join(bin, "claude"), "#!/bin/sh\necho installed\n")
      chmodSync(join(bin, "claude"), 0o755)
      const out = spawnSync("/bin/sh", ["-c", `export PATH=${INSTALLER_PATH}\nclaude`], {
        env: { HOME: home, PATH: "/usr/bin:/bin" },
        encoding: "utf8",
      })
      expect(out.stdout).toBe("installed\n")
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
