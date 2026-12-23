import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"

const wt = process.argv[2] ?? ""
const at = (rel: string) => path.join(wt, rel)
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)] as T
const gone = Symbol()
let busy = false
let count = 0

function attempt<T>(work: () => T): T | typeof gone {
  try {
    return work()
  } catch {
    return gone
  }
}

async function meddle(
  paths: readonly string[],
  pause: number,
): Promise<{ live: string[]; staged: string[]; ops: number }> {
  const live = new Map<string, string>()
  const staged = new Map<string, string>()
  let ops = 0
  const drop = (rel: string) => {
    for (const name of live.keys()) if (name === rel || name.startsWith(`${rel}/`)) live.delete(name)
  }
  const text = () => `someone ${process.pid} ${count++}\n`
  const acts: ((rel: string) => unknown)[] = [
    (rel) => {
      const content = text()
      fs.mkdirSync(path.dirname(at(rel)), { recursive: true })
      fs.writeFileSync(at(rel), content, { flag: "wx" })
      live.set(rel, content)
    },
    (rel) => {
      const content = text()
      const file = fs.openSync(at(rel), "r+")
      drop(rel)
      fs.ftruncateSync(file)
      fs.writeSync(file, content)
      fs.closeSync(file)
      live.set(rel, content)
    },
    (rel) => {
      const content = text()
      const next = `${rel}.${count}.next`
      fs.writeFileSync(at(next), content)
      drop(rel)
      if (attempt(() => fs.renameSync(at(next), at(rel))) === gone) live.set(next, content)
      else live.set(rel, content)
    },
    (rel) => {
      drop(rel)
      fs.unlinkSync(at(rel))
    },
    (rel) => {
      const to = pick(paths)
      const content = live.get(rel)
      if (to === rel) return
      drop(to)
      live.delete(rel)
      if (attempt(() => fs.renameSync(at(rel), at(to))) === gone) {
        if (content) live.set(rel, content)
      } else if (content) live.set(to, content)
    },
    (rel) => fs.chmodSync(at(rel), pick([0o600, 0o644, 0o755])),
    (rel) => {
      const add = spawnSync("git", ["add", "-f", "--", rel], { cwd: wt })
      if (add.status !== 0) return
      const shown = spawnSync("git", ["show", `:${rel}`], { cwd: wt, encoding: "utf8" })
      staged.delete(rel)
      if (shown.status === 0 && shown.stdout.startsWith("someone ")) staged.set(rel, shown.stdout)
    },
  ]
  await new Promise((resolve) => setTimeout(resolve, Math.random() * pause * 4))
  while (busy) {
    if (attempt(() => pick(acts)(pick(paths))) !== gone) ops++
    await new Promise((resolve) => setTimeout(resolve, Math.random() * pause))
  }
  return { live: [...live.values()], staged: [...staged.values()], ops }
}

for await (const line of createInterface({ input: process.stdin })) {
  const { go, paths, pause } = JSON.parse(line) as { go: boolean; paths: string[]; pause: number }
  busy = go
  if (go) void meddle(paths, pause).then((found) => console.log(JSON.stringify(found)))
}
