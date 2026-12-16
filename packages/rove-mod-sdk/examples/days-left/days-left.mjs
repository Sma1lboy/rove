import { readFileSync } from "node:fs"
import { join } from "node:path"

const env = join(process.env.ROVE_MOD_CONFIG_DIR, ".env")
let saved = ""
try {
  saved = readFileSync(env, "utf8")
} catch {}
const setting = (key) => saved.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1].replace(/^["']|["']$/g, "")

const date = setting("DAYS_LEFT_DATE")
if (!date) {
  console.error("Pick a date first: Settings > Mods > Days left.")
  process.exit(1)
}
console.log(JSON.stringify({ name: setting("DAYS_LEFT_NAME") || "Birthday", date }))
