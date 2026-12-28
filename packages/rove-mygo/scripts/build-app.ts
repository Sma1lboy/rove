import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { BUILD, PACKAGE } from "./paths.ts"

const ENTITLEMENTS = resolve(PACKAGE, "entitlements.plist")
const SLOTS = process.env.ROVE_MYGO_JOBS ?? "4"

export const sign = (path: string) => Bun.$`codesign --force --sign - --entitlements ${ENTITLEMENTS} ${path}`.quiet()

export async function buildApp(out: string, options: { automation: boolean }) {
  const tags = options.automation ? "automation" : "mygo_noinspector"
  const strip = options.automation ? "-w" : "-s -w"
  const built = await Bun.$`go build -p ${SLOTS} -tags ${tags} -trimpath -ldflags ${strip} -o ${out} ./app`
    .cwd(PACKAGE)
    .quiet()
    .nothrow()
  if (built.exitCode !== 0 || !existsSync(out)) throw new Error(`go build failed\n${built.stderr}`)
  await sign(out)
}

export const TEST_APP = resolve(BUILD, "rove-mygo-test")
