import { matchPathGlob } from "@/lib/path-glob"
import { repoMatchRank, repoMatches } from "@sma1lboy/rove-core/lib/pure/repo-match.ts"
import type { EnginePick } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { AdoptableWorktree } from "@sma1lboy/rove-core/types/worktree.ts"
import { DEFAULT_BASE_REF } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import { pathIdentity, pathSyntax, samePath } from "@sma1lboy/rove-daemon/path-identity.ts"

export type NewTaskInput =
  | {
      mode?: "create"
      repo: string
      baseRef: string
      vendor: VendorId
      modelEffort?: string
      model?: string
      tier?: string
      prompt?: string
      extraRepos?: readonly string[]
      cloned?: { parentDir: string }
    }
  | {
      mode: "adopt"
      repo: string
      vendor: VendorId
      adopt: readonly { worktreePath: string; branch: string }[]
    }
  | {
      mode: "open"
      repo: string
      vendor: VendorId
    }
  | {
      mode: "scratch"
      dir?: string
      vendor: VendorId
      prompt?: string
      model?: string
      modelEffort?: string
    }

export type NewTaskDialogOptions = {
  defaultCloneParent?: string
  defaultVendor?: VendorId
  availableVendors?: readonly VendorId[]
  discoverAdoptable?: (repo: string) => Promise<readonly AdoptableWorktree[]>
  mainRepos?: ReadonlySet<string>
  initialBaseRef?: string
  recallPick?: (vendor: VendorId) => EnginePick
}

export type DialogTab = "existing" | "clone" | "adopt"

export function nextDialogTab(tab: DialogTab): DialogTab {
  if (tab === "existing") return "clone"
  if (tab === "clone") return "adopt"
  return "existing"
}

export function prevDialogTab(tab: DialogTab): DialogTab {
  if (tab === "existing") return "adopt"
  if (tab === "clone") return "existing"
  return "clone"
}

export type Field =
  | "tabs"
  | "tier"
  | "engine"
  | "effort"
  | "model"
  | "repo"
  | "extras"
  | "intent"
  | "baseRef"
  | "prompt"
  | "cloneUrl"
  | "cloneParent"
  | "cloneFolder"
  | "cloneBaseRef"
  | "adoptFilter"
  | "confirm"

export type PickerMode = "saved" | "browse"

export function pickerModeFor(value: string, repoOptions: readonly string[]): PickerMode {
  const trimmed = value.trim()
  if (repoOptions.includes(trimmed)) return "saved"
  const trailingSeparator = trimmed.endsWith("/") || (pathSyntax(trimmed).sep === "\\" && trimmed.endsWith("\\"))
  if (!trailingSeparator && repoOptions.some((repo) => samePath(repo, trimmed))) return "saved"
  if (isRepoPathInput(trimmed)) return "browse"
  return "saved"
}

export function isRepoPathInput(value: string): boolean {
  return (
    value.startsWith("~") ||
    value.includes("/") ||
    pathSyntax(value).sep === "\\" ||
    (process.platform === "win32" && value.includes("\\"))
  )
}

export const PICKER_MAX_VISIBLE = 8

const PICKER_CHROME_ROWS = 22
const PICKER_MIN_VISIBLE = 2

export function pickerVisibleRows(height: number, cap = PICKER_MAX_VISIBLE): number {
  return Math.max(PICKER_MIN_VISIBLE, Math.min(cap, height - PICKER_CHROME_ROWS))
}

export type PickerWindow = {
  items: readonly string[]
  start: number
  total: number
}

export function stripNewlines(v: string): string {
  return v.replace(/[\r\n]+/g, "")
}

export function isBlankText(v: string): boolean {
  return !/\S/u.test(v)
}

export function nextField(
  field: Field,
  tab: DialogTab = "existing",
  opts: {
    intentVisible?: boolean
    extrasVisible?: boolean
    effortVisible?: boolean
    modelVisible?: boolean
    tierVisible?: boolean
  } = {},
): Field {
  if (field === "confirm") return "tabs"
  if (field === "tabs" && tab === "existing") return "prompt"
  if (field === "tabs" || field === "prompt") return opts.tierVisible ? "tier" : "engine"
  if (field === "tier") return "engine"
  if (field === "engine") return opts.modelVisible ? "model" : opts.effortVisible ? "effort" : firstFieldFor(tab)
  if (field === "model") return opts.effortVisible ? "effort" : firstFieldFor(tab)
  if (field === "effort") return firstFieldFor(tab)
  if (tab === "clone") {
    if (field === "cloneUrl") return "cloneParent"
    if (field === "cloneParent") return "cloneFolder"
    if (field === "cloneFolder") return "cloneBaseRef"
    if (field === "cloneBaseRef") return "confirm"
    return "cloneUrl"
  }
  if (tab === "adopt") {
    return field === "adoptFilter" ? "confirm" : "adoptFilter"
  }
  if (field === "repo") return opts.extrasVisible ? "extras" : opts.intentVisible ? "intent" : "baseRef"
  if (field === "extras") return opts.intentVisible ? "intent" : "baseRef"
  if (field === "intent") return "baseRef"
  if (field === "baseRef") return "confirm"
  return "repo"
}

export function firstFieldFor(tab: DialogTab): Field {
  if (tab === "clone") return "cloneUrl"
  if (tab === "adopt") return "adoptFilter"
  return "repo"
}

export function filterAdoptableByGlob<T extends { path: string }>(list: readonly T[], glob: string): readonly T[] {
  const pattern = glob.trim()
  if (!pattern) return list
  return list.filter((w) => matchPathGlob(pattern, w.path))
}

export function computeRepoOptions(defaultRepo: string, savedRepos: readonly string[]): readonly string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of [defaultRepo, ...savedRepos]) {
    const t = p.trim()
    const key = pathIdentity(t)
    if (!t || seen.has(key)) continue
    seen.add(key)
    out.push(t)
  }
  return out
}

export function splitRepoRow(path: string): { base: string; dir: string } {
  const at =
    pathSyntax(path).sep === "\\" ? Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) : path.lastIndexOf("/")
  if (at < 0 || at === path.length - 1) return { base: path, dir: "" }
  return { base: path.slice(at + 1), dir: path.slice(0, at + 1) }
}

export function filterRepos(all: readonly string[], query: string): readonly string[] {
  const q = query.trim().toLowerCase()
  if (!q) return all
  return all.filter((p) => repoMatches(p, q)).sort((a, b) => repoMatchRank(a, q) - repoMatchRank(b, q))
}

export { filterBranches } from "@sma1lboy/rove-core/lib/pure/branch-match.ts"

export function windowAround(list: readonly string[], cursor: number, cap = PICKER_MAX_VISIBLE): PickerWindow {
  const total = list.length
  if (total <= cap) return { items: list, start: 0, total }
  const half = Math.floor(cap / 2)
  let start = Math.max(0, cursor - half)
  if (start + cap > total) start = total - cap
  return { items: list.slice(start, start + cap), start, total }
}

export function clampCursor(cursor: number, listLength: number): number {
  if (listLength <= 0) return 0
  return Math.max(0, Math.min(listLength - 1, cursor))
}

export function resolveBaseRef(typed: string, filteredBranches: readonly string[], cursor: number): string {
  const t = typed.trim()
  const lower = t.toLowerCase()
  const exact = t ? filteredBranches.find((b) => b.toLowerCase() === lower) : undefined
  if (exact) return exact
  const picked = filteredBranches[cursor]
  if (picked) return picked
  return t || DEFAULT_BASE_REF
}

export type ExistingIntent = "task" | "project"

export function offersProjectIntent(repo: string, mainRepos: ReadonlySet<string>): boolean {
  const key = pathIdentity(repo.trim())
  return key.length > 0 && [...mainRepos].some((main) => pathIdentity(main) === key)
}
