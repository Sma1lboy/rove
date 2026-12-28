import { makeBundle } from "./bundle.ts"

const app = await makeBundle()
await Bun.$`open -n ${app} --args --demo`
