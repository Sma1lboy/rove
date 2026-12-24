import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import { readPersistedUiPrefs } from "@sma1lboy/rove-core/lib/node/persisted-ui-prefs.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { registerMod } from "@sma1lboy/rove-core/state/integrations/mod-registry.ts"
import {
  MOD_MANIFEST_FILENAME,
  modManifestPath,
  parseModManifest,
  readModManifest,
} from "@sma1lboy/rove-daemon/mods/manifest.ts"
import { loadModRegistry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { ApiError } from "../verbs/types.ts"
import { releaseBoardPage } from "./release-board.ts"
import { type SpaceSources, sampleData, sampleManifest, samplePage } from "./space-sample.ts"

const SPACE_ID = "board"
const FOLDER_NAME = /^[a-z0-9][a-z0-9-]{0,47}$/

const NPM_PACKAGE = /^(@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/
const GITHUB_REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/

const PAGES = { list: samplePage, "release-board": releaseBoardPage }
export type SpaceSample = keyof typeof PAGES
export const SPACE_SAMPLES = Object.keys(PAGES) as SpaceSample[]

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

export function filesOf(space: string): Partial<Pick<CreatedSpace, "page" | "manifest">> {
  const [mod, id] = space.split("/")
  const root = loadModRegistry().mods.find((entry) => entry.id === mod)?.root
  const manifest = root && modManifestPath(root)
  if (!manifest) return {}
  try {
    const said = readModManifest(root).manifest.spaces.find((one) => one.id === id)
    return said ? { page: join(root, said.dir, "index.html"), manifest } : { manifest }
  } catch {
    return { manifest }
  }
}

export function createSpace(
  o: SpaceSources & {
    readonly title: string
    readonly id?: string
    readonly icon?: string
    readonly sample?: SpaceSample
  },
): CreatedSpace {
  if (o.npm !== undefined && !NPM_PACKAGE.test(o.npm)) throw new ApiError("--npm takes a package name", "BAD_FLAG")
  if (o.github !== undefined && !GITHUB_REPO.test(o.github)) throw new ApiError("--github takes OWNER/REPO", "BAD_FLAG")
  const sample = o.sample ?? "list"
  const fetches = Boolean(o.npm || o.github)
  if (fetches && sample !== "release-board")
    throw new ApiError("--npm and --github need --sample release-board, the page that shows them", "BAD_FLAG")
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
  const manifest = sampleManifest({ mod, id: SPACE_ID, title: o.title, icon: o.icon, fetches })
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
  writeFileSync(page, PAGES[sample](o.title, readPersistedUiPrefs("claude").locale))
  writeFileSync(join(dir, "data.mjs"), sampleData(space, o))
  writeFileSync(join(dir, MOD_MANIFEST_FILENAME), manifest)
  registerMod({ id: mod, source: { kind: "link" }, root: dir, enabled: true, version, installedAt: Date.now() })
  return { space, dir, page, manifest: join(dir, MOD_MANIFEST_FILENAME) }
}
