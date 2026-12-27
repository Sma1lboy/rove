import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { newPairingId, newPairingSecret, saveHostPairing, saveLink } from "@sma1lboy/rove-core/machines/relay/store.ts"

const [server = "", far = "", hub = ""] = process.argv.slice(2)
const [id, secret] = [newPairingId(), newPairingSecret()]
saveHostPairing(id, { secret, server, peerName: "hubmac", createdAt: new Date().toISOString() }, far)
const heard = () => {
  try {
    return readFileSync(join(far, ".rove/daemon.log"), "utf8").includes(`pairing ${id}: waiting on the relay`)
  } catch {
    return false
  }
}
for (let i = 0; i < 100 && !heard(); i++) await Bun.sleep(200)
if (!heard()) throw new Error("the far daemon never registered with the relay")
saveLink(id, { secret, server, hostName: "deck" }, hub)
const path = join(hub, ".config/rove/state.json")
const state = JSON.parse(readFileSync(path, "utf8"))
writeFileSync(path, JSON.stringify({ ...state, machines: { deck: { host: "deck", auth: { kind: "key" }, relay: { id, server, hostName: "deck" } } } }))
