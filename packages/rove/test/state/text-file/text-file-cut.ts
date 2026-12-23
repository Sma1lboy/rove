import { writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { openRoom, replaceFile } from "@sma1lboy/rove-daemon/daemon/infra/replace-file.ts"

const file = process.argv[2] as string
if (process.argv[3] === "gap") Object.defineProperty(process.versions, "bun", { value: undefined })
const room = openRoom(dirname(file))
const next = join(room, "next")
writeFileSync(next, "mine")
replaceFile(room, next, file, { base: "old", mine: "mine", of: () => process.exit(0) })
