import { writeFileSync } from "node:fs"
import { REPO, TGZ, api, install, seed, version, web } from "./lib.ts"
import { firstSession } from "./route.ts"
const port = Number(process.env.CLIENTS_PORT ?? 7661)
install(TGZ())
console.log("version", version())
seed()
firstSession()
const w = await web(port)
writeFileSync(process.env.CLIENTS_LINK as string, w.url)
console.log("serving", port, REPO)
setInterval(() => writeFileSync(`${process.env.CLIENTS_LINK}.tasks`, JSON.stringify(api("list"))), 5000)
