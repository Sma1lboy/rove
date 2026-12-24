import { spawn } from "node:child_process"
import { join, resolve } from "node:path"
import { freePort, startBridge, stopBridge } from "../tour/shoot.ts"
import { type World, until } from "./harness.ts"
import { hop } from "./proxy.ts"

const REPO = resolve(import.meta.dirname, "../../../..")

export async function localRelay(root: string): Promise<number> {
  const port = await freePort()
  const inspector = await freePort()
  const server = `http://127.0.0.1:${port}`
  spawn(
    "bunx",
    [
      ...["wrangler@4", "dev", "--local", "--port", String(port), "--inspector-port", String(inspector)],
      ...["--assets", join(REPO, "packages/rove-web/dist/relay"), "--persist-to", join(root, "relay")],
    ],
    { cwd: join(REPO, "packages/rove-relay"), env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" }, stdio: "ignore" },
  )
  if (!(await until(async () => (await fetch(server)).ok, 90_000))) throw new Error("the local relay did not start")
  return port
}

export async function overRelay(w: World, root: string): Promise<World> {
  const port = await localRelay(root)
  const server = `http://127.0.0.1:${port}`
  await stopBridge(w.bridge)
  const bridge = await startBridge(w.a.home, undefined, server)
  const h = await hop(port)
  return { ...w, hop: h, bridge: { ...bridge, url: bridge.url.replaceAll(String(port), String(h.port)) } }
}
