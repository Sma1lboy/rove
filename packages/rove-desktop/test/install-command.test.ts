import { afterAll, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { installCommand, installLog } from "../src/shell/install-command"

const root = mkdtempSync(join(tmpdir(), "rove-desktop-install-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

test.skipIf(process.platform === "win32")("the first install fails when its script only half downloads", () => {
  writeFileSync(join(root, "curl"), '#!/bin/sh\necho "touch $HOME/script-ran"\nexit 18\n')
  chmodSync(join(root, "curl"), 0o755)
  const { run, shown } = installCommand({}, "darwin")
  const done = spawnSync("/bin/sh", ["-c", run], {
    encoding: "utf8",
    env: { HOME: root, PATH: `${root}:/usr/bin:/bin` },
  })
  expect(done.status).toBe(1)
  expect(existsSync(join(root, "script-ran"))).toBe(false)
  const output = installLog(shown)
  output.append(done.stderr)
  expect(output.failure(done.status)).toEqual({
    status: "Could not download the Rove installer, so nothing was installed. Check your connection, then try again.",
    log: `$ ${shown}\n`,
  })
})

test("redraws replace just the progress line, including when a chunk ends in a carriage return", () => {
  const { append } = installLog("install")
  append("Installing Bun\n\r### 12.5%\r###### 32.0%")
  expect(append("\r######## 61.3%\r")).toBe("$ install\nInstalling Bun\n######## 61.3%")
  expect(append("############ 100.0%\r")).toBe("$ install\nInstalling Bun\n############ 100.0%")
  expect(append("\n\u001b[32mdone\u001b[0m\n")).toBe("$ install\nInstalling Bun\n############ 100.0%\ndone\n")
})

test("a multi-line installer failure shows the reason above the log, leaving upgrade examples in the log", () => {
  const output = installLog("install")
  const reason = "bun 1.2.4 at /opt/homebrew/bin/bun is too old — Rove needs 1.3.11 or newer."
  output.append(`bun found: /opt/homebrew/bin/bun (1.2.4)\n\u001b[31merror: ${reason}\n`)
  output.append(
    "\n  Upgrade it, then re-run this script:\n    brew upgrade bun\n    npm install -g bun@latest\u001b[0m\n",
  )
  const { status, log } = output.failure(1)
  expect(status).toBe(reason)
  expect(log).not.toContain(reason)
  expect(log).toContain("brew upgrade bun")
})

test("an interrupted download never presents progress as the reason for failure", () => {
  const output = installLog("install")
  output.append("Installing Bun\n### 12.5%")
  expect(output.failure(null).status).toBe("The installer stopped with an error.")
  expect(installLog("install").failure(7)).toEqual({
    status: "The installer stopped with an error (exit 7).",
    log: "$ install\n",
  })
})
