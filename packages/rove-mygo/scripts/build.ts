import { TEST_APP, buildApp } from "./build-app.ts"
import { buildWeb } from "./build-web.ts"
import { setUp } from "./setup.ts"

await setUp()
const [web] = await Promise.all([buildWeb(), buildApp(TEST_APP, { automation: true })])
console.log(`${web.sources} sources, ${web.rules} style rules, ${web.selectors} selectors`)
