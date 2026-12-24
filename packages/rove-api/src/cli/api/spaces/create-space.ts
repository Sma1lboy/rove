import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { registerMod } from "@sma1lboy/rove-core/state/integrations/mod-registry.ts"
import { MOD_MANIFEST_FILENAME, parseModManifest } from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { ApiError } from "../verbs/types.ts"
import { sampleData, sampleManifest, samplePage } from "./space-sample.ts"

const SPACE_ID = "board"
const FOLDER_NAME = /^[a-z0-9][a-z0-9-]{0,47}$/

const nameFrom = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 48)
    .replace(/^-+|-+$/g, "")

export interface CreatedSpace {
  readonly space: string
  readonly dir: string
  readonly page: string
  readonly manifest: string
}

export function createSpace(o: { readonly title: string; readonly id?: string; readonly icon?: string }): CreatedSpace {
  const modsDir = join(dirname(kvStatePath()), "mods")
  const taken = (name: string): boolean =>
    existsSync(join(modsDir, name)) || loadModRegistry().mods.some((mod) => mod.id === `local.${name}`)
  let name = o.id ?? nameFrom(o.title)
  if (!name) for (let n = 1; !name || taken(name); n++) name = n === 1 ? "space" : `space-${n}`
  if (!FOLDER_NAME.test(name))
    throw new ApiError("--id takes 1 to 48 lowercase letters, digits and hyphens", "BAD_FLAG")
  const dir = join(modsDir, name)
  if (taken(name))
    throw new ApiError(`there is already a space or mod named ${name}`, "SPACE_EXISTS", {
      dir,
      hint: "edit the one that is there, or pass another --id",
    })

  const mod = `local.${name}`
  const space = `${mod}/${SPACE_ID}`
  const manifest = sampleManifest({ mod, id: SPACE_ID, title: o.title, icon: o.icon })
  let version: string
  try {
    version = parseModManifest(manifest).manifest.version
  } catch (err) {
    throw new ApiError(errorMessage(err), "BAD_FLAG")
  }

  const page = join(dir, "web", "index.html")
  mkdirSync(modsDir, { recursive: true })
  mkdirSync(dir)
  mkdirSync(dirname(page))
  writeFileSync(page, samplePage(o.title))
  writeFileSync(join(dir, "data.mjs"), sampleData(space))
  writeFileSync(join(dir, MOD_MANIFEST_FILENAME), manifest)
  registerMod({ id: mod, source: { kind: "link" }, root: dir, enabled: true, version, installedAt: Date.now() })
  return { space, dir, page, manifest: join(dir, MOD_MANIFEST_FILENAME) }
}
