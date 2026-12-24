import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import test from "node:test"
import { pick, readWalks, resultOf, shards, split, stepsText, withoutPaths } from "./browser-walks.mjs"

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
  const count = "walk steps: 4 of 4, 0 skipped"
  assert.equal(
    resultOf({ status: 1, text: `x ${said} (page process 7)` }).said,
    "failed (1), the browser crashed during a step",
  )
  assert.equal(resultOf({ status: 1, text: "Timeout 15000ms exceeded" }).said, "failed (1)")
  assert.equal(resultOf({ status: 1, text: count, floor: 4 }).state, "red")
  assert.equal(resultOf({ status: 0, text: `${said}\n${count}`, floor: 4 }).state, "ok")
})

test("a walk that exits 0 passes only with a step count that is whole and not under its floor", () => {
  const of = (line, more) => resultOf({ status: 0, text: `✓ one\n${line}\n`, floor: 40, ...more })
  assert.deepEqual(of("walk steps: 41 of 41, 1 skipped"), {
    state: "ok",
    said: "ok",
    steps: { ran: 41, planned: 41, skipped: 1 },
  })
  assert.deepEqual(
    [of("walk steps: 0 of 0, 0 skipped").state, of("walk steps: 0 of 0, 0 skipped").said],
    ["red", "0 steps ran"],
  )
  assert.equal(of("walk steps: 40 of 41, 0 skipped").said, "only 40 of 41 steps ran")
  assert.equal(of("walk steps: 39 of 39, 0 skipped").said, "only 39 steps ran, walks.tsv asks for 40")
  assert.equal(of("all passed").state, "red")
  assert.equal(of("all passed").said, "no step count in the log")
  assert.equal(of("walk steps: 3 of 3, 0 skipped", { floor: null }).said, "ok, no floor set")
})

test("an old commit whose walks count no steps is neither passed nor failed, but a red one stays red", () => {
  assert.equal(resultOf({ status: 0, text: "all passed", floor: 40, counts: false }).state, "old")
  assert.equal(resultOf({ status: 1, text: "1 failed", floor: 40, counts: false }).state, "red")
})

test("the steps cell says how many ran, the floor and what was skipped", () => {
  assert.equal(stepsText({ ran: 41, planned: 41, skipped: 2 }, 40), "41 of 41 (at least 40, 2 skipped)")
  assert.equal(stepsText({ ran: 3, planned: 3, skipped: 0 }, null), "3 of 3 (no floor)")
  assert.equal(stepsText(null, 40), "none counted (at least 40)")
})
