import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import test from "node:test"
import { pick, readWalks, shards, walksForChange } from "./browser-walks.mjs"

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

test("a change runs only the walks it touches", async () => {
  const names = async (files) => (await walksForChange(files, walks)).map((w) => w.name)
  assert.deepEqual(await names(["docs/HARNESS.md"]), [])
  assert.deepEqual(await names(["packages/rove-harness/e2e/web-file-back.ts"]), [
    "file-back.chromium",
    "file-back.webkit",
  ])
  assert.ok((await names(["packages/rove-web/src/app.tsx"])).includes("phone-tabs.webkit"))
})
