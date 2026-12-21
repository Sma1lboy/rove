import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { NO_DISCLAIM_ENV, resolveDisclaimHelper, wrapSpawnWithDisclaim } from "../src/shell/disclaim"

const SOURCE = resolve(import.meta.dir, "../macos/rove-disclaim.c")

describe("wrapSpawnWithDisclaim", () => {
  test("wraps command and argv on darwin when helper is executable", () => {
    const helper = "/Applications/Rove.app/Contents/Resources/rove-disclaim"
    const wrapped = wrapSpawnWithDisclaim("/opt/homebrew/bin/rove", ["--web", "--port", "7890"], {
      platform: "darwin",
      env: {},
      helperPath: helper,
      isExecutable: (p) => p === helper,
    })
    expect(wrapped).toEqual({
      command: helper,
      args: ["/opt/homebrew/bin/rove", "--web", "--port", "7890"],
      disclaimed: true,
    })
  })

  test("resolves the first executable helper from searchDirs on darwin", () => {
    const first = "/missing/rove-disclaim"
    const second = "/dev/dist/bin/rove-disclaim"
    const helper = resolveDisclaimHelper({
      platform: "darwin",
      env: {},
      searchDirs: ["/missing", "/dev/dist/bin"],
      isExecutable: (p) => p === second && p !== first,
    })
    expect(helper).toBe(second)
  })

  test("passes through untouched on darwin when helper is missing or not executable", () => {
    const wrapped = wrapSpawnWithDisclaim("/opt/homebrew/bin/rove", ["--web"], {
      platform: "darwin",
      env: {},
      helperPath: "/missing/rove-disclaim",
      isExecutable: () => false,
    })
    expect(wrapped).toEqual({
      command: "/opt/homebrew/bin/rove",
      args: ["--web"],
      disclaimed: false,
    })
  })

  test("passes through untouched on non-darwin platforms even when a helper path is executable", () => {
    const helper = "/app/resources/rove-disclaim"
    const linux = wrapSpawnWithDisclaim("/usr/bin/rove", ["--web"], {
      platform: "linux",
      env: {},
      helperPath: helper,
      isExecutable: () => true,
    })
    const win32 = wrapSpawnWithDisclaim("C:\\rove.exe", ["--web"], {
      platform: "win32",
      env: {},
      helperPath: helper,
      isExecutable: () => true,
    })
    expect(linux).toEqual({ command: "/usr/bin/rove", args: ["--web"], disclaimed: false })
    expect(win32).toEqual({ command: "C:\\rove.exe", args: ["--web"], disclaimed: false })
  })

  test("disables wrapping when ROVE_DESKTOP_NO_DISCLAIM is enabled", () => {
    const helper = "/Applications/Rove.app/Contents/Resources/rove-disclaim"
    const disabled = wrapSpawnWithDisclaim("/opt/homebrew/bin/rove", ["--web"], {
      platform: "darwin",
      env: { [NO_DISCLAIM_ENV]: "1" },
      helperPath: helper,
      isExecutable: () => true,
    })
    const enabled = wrapSpawnWithDisclaim("/opt/homebrew/bin/rove", ["--web"], {
      platform: "darwin",
      env: { [NO_DISCLAIM_ENV]: "0" },
      helperPath: helper,
      isExecutable: () => true,
    })
    expect(disabled).toEqual({ command: "/opt/homebrew/bin/rove", args: ["--web"], disclaimed: false })
    expect(enabled).toEqual({
      command: helper,
      args: ["/opt/homebrew/bin/rove", "--web"],
      disclaimed: true,
    })
  })

  test("does not double-wrap when command is already the helper", () => {
    const helper = "/Applications/Rove.app/Contents/Resources/rove-disclaim"
    const wrapped = wrapSpawnWithDisclaim(helper, ["/bin/echo", "hi"], {
      platform: "darwin",
      env: {},
      helperPath: helper,
      isExecutable: () => true,
    })
    expect(wrapped).toEqual({ command: helper, args: ["/bin/echo", "hi"], disclaimed: false })
  })
})

describe("macos rove-disclaim native helper", () => {
  test.skipIf(process.platform !== "darwin")(
    "compiles and forwards stdout, stderr, exit codes, signals, and shebang scripts",
    () => {
      const dir = mkdtempSync(join("/tmp", "rove-disclaim-test-"))
      try {
        const helper = join(dir, "rove-disclaim")
        const compiled = spawnSync("cc", ["-O2", "-Wall", "-Wextra", "-Werror", "-o", helper, SOURCE], {
          encoding: "utf8",
        })
        expect(compiled.status).toBe(0)

        const stdio = wrapSpawnWithDisclaim("/bin/sh", ["-c", "printf out-ok; printf err-ok >&2"], {
          env: {},
          helperPath: helper,
        })
        expect(stdio.disclaimed).toBe(true)
        const okRun = spawnSync(stdio.command, stdio.args, { encoding: "utf8" })
        expect(okRun.status).toBe(0)
        expect(okRun.stdout).toBe("out-ok")
        expect(okRun.stderr).toBe("err-ok")

        const nonZero = wrapSpawnWithDisclaim("/bin/sh", ["-c", "exit 42"], { env: {}, helperPath: helper })
        const exitRun = spawnSync(nonZero.command, nonZero.args, { encoding: "utf8" })
        expect(exitRun.status).toBe(42)

        const signaled = wrapSpawnWithDisclaim("/bin/sh", ["-c", "kill -TERM $$"], { env: {}, helperPath: helper })
        const sigRun = spawnSync(signaled.command, signaled.args, { encoding: "utf8" })
        expect(sigRun.signal).toBe("SIGTERM")

        const missing = wrapSpawnWithDisclaim(join(dir, "no-such-binary"), [], { env: {}, helperPath: helper })
        const missingRun = spawnSync(missing.command, missing.args, { encoding: "utf8" })
        expect(missingRun.status).toBe(127)
        expect(missingRun.stderr).toContain("rove-disclaim:")

        const usageRun = spawnSync(helper, [], { encoding: "utf8" })
        expect(usageRun.status).toBe(2)

        const script = join(dir, "shim.sh")
        writeFileSync(script, '#!/bin/sh\nprintf "arg:%s" "$1"\n', "utf8")
        chmodSync(script, 0o755)
        const shim = wrapSpawnWithDisclaim(script, ["hello"], { env: {}, helperPath: helper })
        const shimRun = spawnSync(shim.command, shim.args, { encoding: "utf8" })
        expect(shimRun.status).toBe(0)
        expect(shimRun.stdout).toBe("arg:hello")
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
})
