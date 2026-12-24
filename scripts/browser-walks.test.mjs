import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import test from "node:test"
import { pick, readWalks, resultOf, shards, split, withoutPaths } from "./browser-walks.mjs"

const HARNESS = new URL("../packages/rove-harness/", import.meta.url)
const walks = readWalks(readFileSync(new URL("e2e/walks.tsv", HARNESS), "utf8"))

test("every listed walk has its own name and a file that is there", () => {
  assert.equal(new Set(walks.map((w) => w.name)).size, walks.length)
  for (const { name, command } of walks) {
    const file = /e2e\/[^ ]+\.ts/.exec(command)?.[0]
    if (file) assert.ok(existsSync(new URL(file, HARNESS)), `${name}: ${file}`)
  }
})

test("the full list lands in shards once each, and network walks never share a machine with the rest", () => {
  const all = shards(walks)
  const names = all.flatMap((s) => s.walks.map((w) => w.name))
  assert.deepEqual([...names].sort(), walks.map((w) => w.name).sort())
  const far = new Set(walks.filter((w) => w.needs.includes("far")).map((w) => w.name))
  for (const s of all) assert.ok(s.walks.every((w) => far.has(w.name) === s.needs.includes(" far ")))
})

test("a walk repeats at most ten times", () => {
  const one = pick(walks, { only: "^file-back", browser: "webkit" })
  assert.deepEqual(
    one.map((w) => w.name),
    ["file-back.webkit"],
  )
  assert.equal(shards(one, "500").flatMap((s) => s.walks).length, 10)
})

test("a walk listed for WebKit does not open only Chromium", () => {
  for (const { name, browser, command } of walks) {
    const file = /e2e\/[^ ]+\.ts/.exec(command)?.[0]
    if (browser !== "webkit" || !file) continue
    const text = readFileSync(new URL(file, HARNESS), "utf8")
    assert.ok(!text.includes("chromium.launch(") || text.includes("webkit"), `${name}: ${file} opens Chromium`)
  }
})

test("a log names no folder of the machine it ran on", () => {
  const at = { workspace: "/home/runner/work/rove/rove", home: "/home/runner" }
  assert.equal(
    withoutPaths("at /home/runner/work/rove/rove/a.ts and /home/runner/.cache/b", at),
    "at ./a.ts and ~/.cache/b",
  )
})

test("walks missing from the commit are named, and a run where none is there fails", () => {
  const two = pick(walks, { only: "^(docs|files)[.]chromium$" })
  const { here, missing } = split(two, (file) => file.endsWith("web-docs.ts"))
  assert.deepEqual([here.map((w) => w.name), missing], [["docs.chromium"], ["files.chromium"]])
  assert.throws(() => split(two, () => false), /none is in this commit/)
  assert.throws(() => split([], () => true), /nothing to run/)
})

test("a red walk says when the browser crashed during a step, and stays red", () => {
  const text = readFileSync(new URL("e2e/crash/why-stuck.ts", HARNESS), "utf8")
  const said = /BROWSER_CRASHED = "(.+)"/.exec(text)[1]
  assert.equal(
    resultOf({ status: 1, text: `x ${said} (page process 7)` }),
    "failed (1), the browser crashed during a step",
  )
  assert.equal(resultOf({ status: 1, text: "Timeout 15000ms exceeded" }), "failed (1)")
  assert.equal(resultOf({ status: 0, text: said }), "ok")
})
