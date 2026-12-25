import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { api, seedHome, sh, stopHome } from "../e2e/tour/seed.ts"

const roveDir = resolve(import.meta.dirname, "../../rove")
const version = JSON.parse(readFileSync(join(roveDir, "package.json"), "utf8")).version
const root = realpathSync(mkdtempSync(join(tmpdir(), "start-")))
const home = await seedHome("empty", root, roveDir, version)
const bin = join(home.home, ".stand-ins/claude")
const works = `#!/bin/bash\nexec -a claude node "${resolve(import.meta.dirname, "../e2e/stop/claude.mjs")}" "$@"\n`
writeFileSync(join(home.home, ".config/rove/state.json"), JSON.stringify({ "app.lastRunVersion": version, welcomed: true, skillHintSeen: "1" }))
const repo = join(root, "demo")
mkdirSync(repo)
sh(root, repo, "git init -q -b main && git commit -q --allow-empty -m first", home.env)
const asked = (text: string) => {
  try {
    return readFileSync(join(home.home, "asked.jsonl"), "utf8").split("\n").filter((line) => line === JSON.stringify(text)).length
  } catch {
    return 0
  }
}
let bad = 0
try {
  for (const [name, script, delay, tab, want] of [
    ["quick start", works, 0, true, 1],
    ["quick start, no tab named", works, 0, false, 1],
    ["shell takes 4 s", works, 4, true, 1],
    ["shell takes 4 s, no tab named", works, 4, false, 1],
    ["engine fails to start", "#!/bin/bash\necho broken config >&2\nexit 3\n", 2, true, 0],
    ["engine never appears", works, 60, true, 0],
  ] as const) {
    writeFileSync(bin, script, { mode: 0o755 })
    for (const rc of [".bash_profile", ".zprofile"]) writeFileSync(join(home.home, rc), `sleep ${delay}\n`)
    const text = `hello ${name}`
    const { taskId } = api(home, ["add", "--repo", repo, "--no-parent", "--title", name, "--command", "claude", "--start"]) as { taskId: string }
    const began = Date.now()
    let said = ""
    try {
      said = JSON.stringify(api(home, ["send", "--task-id", taskId, ...(tab ? ["--tab", "tab-1"] : []), "--plain", "--prompt", text]))
    } catch (err) {
      said = String((err as { stderr?: string }).stderr ?? err)
    }
    const took = Date.now() - began
    await new Promise((done) => setTimeout(done, 2_000))
    const got = asked(text)
    if (got !== want) bad++
    console.log(`${got === want ? "ok " : "BAD"} ${name}: engine got it ${got} time(s), send took ${took} ms\n    ${said.replaceAll(root, "<root>").trim().slice(0, 420)}`)
  }
} finally {
  stopHome(home)
  rmSync(root, { recursive: true, force: true })
}
process.exit(bad ? 1 : 0)
