import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const SCRIPT = fileURLToPath(new URL("walks-install.sh", import.meta.url))

function install({ systemFails = 0, downloadFails = 0 }) {
  const dir = mkdtempSync(join(tmpdir(), "walks-install-"))
  const calls = join(dir, "calls")
  const summary = join(dir, "summary")
  for (const file of [calls, summary]) writeFileSync(file, "")
  const fake = (name, fails) => {
    const path = join(dir, name)
    const count = `n=$(grep -c "^${name} timeout\\|^${name} -k" "${calls}")`
    writeFileSync(path, `#!/bin/bash\necho "${name} $*" >> "${calls}"\n${count}\n${fails}\n`)
    chmodSync(path, 0o755)
  }
  fake("sudo", `[ "$1" != timeout ] || [ "$n" -gt ${systemFails} ]`)
  fake("timeout", `[ "$n" -gt ${downloadFails} ]`)
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, WEBKIT: "webkit", X: "xvfb xdotool" }
  const run = spawnSync("bash", [SCRIPT], { encoding: "utf8", env: { ...env, GITHUB_STEP_SUMMARY: summary } })
  const lines = readFileSync(calls, "utf8")
  const count = (start) => lines.split("\n").filter((line) => line.startsWith(start)).length
  return {
    status: run.status,
    said: run.stdout,
    summary: readFileSync(summary, "utf8"),
    lines,
    tries: count("sudo timeout"),
    downloads: count("timeout -k"),
  }
}

test("an install that works runs once and asks for every package and browser", () => {
  const { status, said, tries, downloads, lines } = install({})
  assert.deepEqual({ status, said, tries, downloads }, { status: 0, said: "", tries: 1, downloads: 1 })
  assert.match(lines, /_ 5 fonts-noto-cjk ffmpeg elfutils xvfb xdotool chromium webkit/)
  assert.match(lines, /playwright install chromium webkit/)
})

test("a try that fails is made again, away from the slow mirror", () => {
  const { status, said, tries, lines } = install({ systemFails: 2 })
  assert.deepEqual({ status, tries }, { status: 0, tries: 3 })
  assert.match(said, /::warning::Installing the system packages failed or took too long \(try 2 of 3\)/)
  assert.match(lines, /sed -i \/azure\/d/)
  assert.equal(install({ downloadFails: 1 }).status, 0)
})

test("three failed tries are red, and say that the install failed and no walk ran", () => {
  const { status, said, summary, tries } = install({ systemFails: 9 })
  assert.deepEqual({ status, tries }, { status: 1, tries: 3 })
  for (const text of [said, summary]) assert.match(text, /Installing the browsers .* failed 3 times.*No walk ran/)
  assert.match(install({ downloadFails: 9 }).said, /last at the browsers/)
})
