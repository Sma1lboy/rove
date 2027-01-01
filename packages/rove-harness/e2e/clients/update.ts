import { rove } from "./lib.ts"
const r = rove("update")
console.log(r.code, r.out, r.err)
process.exit(r.code ?? 1)
