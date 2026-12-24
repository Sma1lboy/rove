import { joinDrill } from "@sma1lboy/rove-core/lib/node/path-helpers.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { type PickerMode, isRepoPathInput, splitRepoRow } from "./state"

export function splitRepoInput(value: string, resolved: boolean): { name: string; dir: string } {
  if (!resolved) return { name: value, dir: "" }
  const { base, dir } = splitRepoRow(value.trim())
  return { name: base, dir }
}

export type RepoResolution =
  | { kind: "path"; path: string }
  | { kind: "ambiguous"; name: string; matches: readonly string[] }

export function resolveRepoInput(value: string, repoOptions: readonly string[]): RepoResolution {
  const trimmed = value.trim()
  if (!trimmed || isRepoPathInput(trimmed)) return { kind: "path", path: trimmed }
  const matches = repoOptions.filter((p) => splitRepoRow(p).base === trimmed)
  if (matches.length === 1) return { kind: "path", path: matches[0] as string }
  if (matches.length > 1) return { kind: "ambiguous", name: trimmed, matches }
  return { kind: "path", path: trimmed }
}

export function nameOrPath(path: string, repoOptions: readonly string[]): string {
  const name = splitRepoInput(path, true).name
  const back = resolveRepoInput(name, repoOptions)
  return back.kind === "path" && samePath(back.path, path) ? name : path
}

export type RepoCompletion = { value: string; collapse: boolean }

export function completeRepoInput(args: {
  value: string
  mode: PickerMode
  highlighted: string | undefined
  baseExpanded: string
  repoOptions: readonly string[]
}): RepoCompletion | null {
  const { value, mode, highlighted, baseExpanded, repoOptions } = args
  if (!highlighted) return null
  if (mode === "browse") {
    const next = joinDrill(value, baseExpanded, highlighted)
    return next === value ? null : { value: next, collapse: false }
  }
  const next = nameOrPath(highlighted, repoOptions)
  return next === value.trim() ? null : { value: next, collapse: true }
}
