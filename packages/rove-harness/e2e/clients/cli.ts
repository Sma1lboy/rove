import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { HOME, PREFIX, REPO, TGZ, api, at, check, install, main, rove, run, seed, until, version } from "./lib.ts"

const OLD = process.env.CLIENTS_OLD ?? "0.9.360"
const said = (id: string) => JSON.stringify(api("read-output", "--task-id", id))
await main(async () => {
  at("fresh install")
  install(TGZ())
  const now = version()
  check("rove --version answers", /^rove 0\.9\.361/.test(now), now)
  seed()
  const talk = async (title: string, word: string) => {
    const made = api("add", "--repo", REPO, "--no-parent", "--title", title, "--command", "claude", "--prompt", word)
    check(`${title}: a session starts`, made.taskId && made.delivered, made)
    check(`${title}: the agent answers`, await until(() => said(made.taskId).includes(`Stand-in heard: ${word}`), 40_000), said(made.taskId).slice(0, 700))
    return made.taskId as string
  }
  const send = async (id: string, word: string) => {
    const r = api("send", "--task-id", id, "--prompt", word)
    check(`a message goes to the running session (${word})`, await until(() => said(id).includes(`Stand-in heard: ${word}`), 40_000), r)
  }
  const first = await talk("fresh", "word-fresh")
  check("the list has it", api("list").tasks?.some((t: any) => t.id === first))
  check("doctor runs", [0, 1].includes(rove("doctor").code as number), rove("doctor").err)
  check("the daemon stops", rove("daemon", "stop").code === 0)
  const gone = run("npm", ["uninstall", "-g", "--prefix", PREFIX, "@sma1lboy/rove"], 120)
  check("npm takes it out", gone.code === 0, gone.err)

  at(`update from ${OLD}`)
  install(`@sma1lboy/rove@${OLD}`)
  check("the old version answers", version() === `rove ${OLD}`, version())
  const old = await talk("before", "word-before")
  const tgz = readFileSync(TGZ())
  const manifest = JSON.parse(readFileSync(process.env.CLIENTS_MANIFEST as string, "utf8"))
  const hash = (kind: string, as: "hex" | "base64") => createHash(kind).update(tgz).digest(as)
  const registry = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const u = new URL(req.url)
      if (u.pathname === "/rove.tgz") return new Response(tgz)
      const up = await fetch(`https://registry.npmjs.org${u.pathname}${u.search}`, { headers: { accept: req.headers.get("accept") ?? "*/*" } })
      if (!/^\/@sma1lboy(%2f|\/)rove$/i.test(u.pathname) || !up.ok) return new Response(up.body, { status: up.status })
      const doc = (await up.json()) as any
      doc.versions[manifest.version] = { ...manifest, _id: `${doc.name}@${manifest.version}`, dist: { tarball: `http://127.0.0.1:${registry.port}/rove.tgz`, shasum: hash("sha1", "hex"), integrity: `sha512-${hash("sha512", "base64")}` } }
      if (doc.time) doc.time[manifest.version] = new Date().toISOString()
      doc["dist-tags"].latest = manifest.version
      return Response.json(doc)
    },
  })
  writeFileSync(join(HOME, ".npmrc"), `prefix=${PREFIX.replaceAll("\\", "/")}\n@sma1lboy:registry=http://127.0.0.1:${registry.port}/\n`)
  const r = await new Promise<{ code: number | null; out: string }>((done) => {
    const p = Bun.spawn([process.execPath, join(import.meta.dirname, "update.ts")], { env: { ...process.env, CLIENTS_ROOT: join(HOME, "..") }, stdout: "pipe", stderr: "inherit" })
    void new Response(p.stdout).text().then(async (out) => done({ code: await p.exited, out }))
  })
  console.log(r.out.slice(0, 2500))
  check("rove update ends well", r.code === 0, r.out.slice(-900))
  check("it is the new version", version() === now, version())
  check("the session from before is there", api("list").tasks?.some((t: any) => t.id === old), api("list"))
  check("its talk is there", said(old).includes("Stand-in heard: word-before"), said(old).slice(0, 500))
  await send(old, "word-after")
  await talk("new-after", "word-new")
  void registry.stop(true)
})
