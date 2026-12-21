import { pathSyntax } from "@sma1lboy/rove-daemon/path-identity.ts"
import { filterRepos, splitRepoRow } from "./state"

export const NO_FOLDER = ""
export const OPEN_FOLDER_ROW = "\0open-folder"
export const BROWSE_UP_ROW = "\0browse-up"
export const BROWSE_SELECT_HERE_ROW = "\0browse-select-here"
export const BROWSE_BACK_ROW = "\0browse-back"

export function duplicateBasenames(repos: readonly string[]): ReadonlySet<string> {
  const counts = new Map<string, number>()
  for (const repo of repos) {
    const base = splitRepoRow(repo).base.toLowerCase()
    counts.set(base, (counts.get(base) ?? 0) + 1)
  }
  const dupes = new Set<string>()
  for (const [base, n] of counts) {
    if (n > 1) dupes.add(base)
  }
  return dupes
}

export function initialBrowseDir(selectedRepo: string, defaultRepo: string, homeDir: string): string {
  const seed = selectedRepo.trim() || defaultRepo.trim()
  if (seed) {
    const { dir } = splitRepoRow(seed)
    if (dir) return dir
  }
  const sep = pathSyntax(homeDir).sep
  if (!homeDir) return sep
  return homeDir.endsWith(sep) ? homeDir : `${homeDir}${sep}`
}

export type SavedPickerModel = {
  readonly showNoFolder: boolean
  readonly recent: readonly string[]
  readonly items: readonly string[]
}

export function buildSavedPicker(opts: {
  noFolderLabel: string
  repoOptions: readonly string[]
  query: string
}): SavedPickerModel {
  const q = opts.query.trim().toLowerCase()
  const showNoFolder = !q || opts.noFolderLabel.toLowerCase().includes(q)
  const recent = filterRepos(opts.repoOptions, q)
  const items: string[] = [...(showNoFolder ? [NO_FOLDER] : []), ...recent, OPEN_FOLDER_ROW]
  return { showNoFolder, recent, items }
}
