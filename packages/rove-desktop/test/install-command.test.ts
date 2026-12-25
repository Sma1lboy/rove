import { afterEach, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { installCommand } from "../src/shell/install-command"

const root = mkdtempSync(join(tmpdir(), "rove-desktop-install-"))
afterEach(() => rmSync(root, { recursive: true, force: true }))

test.skipIf(process.platform === "win32")("the first install fails when its script only half downloads", () => {
  writeFileSync(join(root, "curl"), '#!/bin/sh\necho "touch $HOME/script-ran"\nexit 18\n')
  chmodSync(join(root, "curl"), 0o755)
  const { run } = installCommand({}, "darwin")
  const done = spawnSync("/bin/sh", ["-c", run], {
    encoding: "utf8",
    env: { HOME: root, PATH: `${root}:/usr/bin:/bin` },
  })
  expect(done.status).toBe(1)
  expect(done.stderr).toContain("nothing was installed")
  expect(existsSync(join(root, "script-ran"))).toBe(false)
})
