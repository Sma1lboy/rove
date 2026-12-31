import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { lesson } from "../markup/lesson.ts"
import { openRelay } from "../media-relay/relay.ts"
import { lanSite } from "../preview-origin/lan-site.ts"
import { lanAddress } from "../preview-origin/sites.ts"
import { api, seedHome } from "../tour/seed.ts"
import { startBridge } from "../tour/shoot.ts"
const REPO = resolve(import.meta.dirname, "../../../..")
const out = "/tmp/r18"
const lan = lanAddress()
if (!lan) throw new Error("no network address")
const root = mkdtempSync(join(tmpdir(), "r18-"))
const relay = await openRelay(REPO, 8797, out)
const { version } = JSON.parse(readFileSync(join(REPO, "packages/rove/package.json"), "utf8"))
const shop = lanSite(lan, "SHOP")
const https = (u: string) =>
  u.replaceAll("http://127.0.0.1:8797", "https://relay.localhost:8443")
    .replaceAll(encodeURIComponent("http://127.0.0.1:8797"), encodeURIComponent("https://relay.localhost:8443"))
const vars: Record<string, unknown> = { lanIp: lan, lesson: `http://localhost:${lesson.port}/`, shop: `http://${lan}:${shop.port}/` }
for (const which of ["lan", "relay"]) {
  const at = join(root, which)
  mkdirSync(at)
  const home = await seedHome("full", at, join(REPO, "packages/rove"), version)
  const tasks = (api(home, ["list"]) as { tasks: { id: string; title: string }[] }).tasks
  const task = tasks.find((t) => t.title === "Fix login redirect loop")?.id ?? tasks[0]?.id
  const bridge = which === "relay" ? await startBridge(home, undefined, relay.origin) : await startBridge(home, undefined, undefined, lan)
  const url = which === "relay" ? https(bridge.url) : bridge.url.replace(/\/\/(127\.0\.0\.1|localhost)(?=[:/])/, `//${lan}`)
  vars[which] = { url, task, home: home.home }
  console.log(which, url.replace(/(code|token)=[^&]+/g, "$1=.."), task)
}
writeFileSync(join(out, "vars.json"), JSON.stringify(vars))
writeFileSync(join(out, "ready"), "")
setInterval(() => {}, 1e6)
