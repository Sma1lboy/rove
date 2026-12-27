import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { newPairingId, newPairingSecret, saveHostPairing, saveLink } from "@sma1lboy/rove-core/machines/relay/store.ts"

const [server = "", far = "", hub = ""] = process.argv.slice(2)
const [id, secret] = [newPairingId(), newPairingSecret()]
saveHostPairing(id, { secret, server, peerName: "hubmac", createdAt: new Date().toISOString() }, far)
saveLink(id, { secret, server, hostName: "deck" }, hub)
const path = join(hub, ".config/rove/state.json")
const state = JSON.parse(readFileSync(path, "utf8"))
writeFileSync(path, JSON.stringify({ ...state, machines: { deck: { host: "deck", auth: { kind: "key" }, relay: { id, server, hostName: "deck" } } } }))
