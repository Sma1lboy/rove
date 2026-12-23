import { unquoteGitPath } from "./git-parsers"

export type StubNote =
  | { readonly kind: "large"; readonly added: number; readonly deleted: number }
  | { readonly kind: "unlisted" }
  | { readonly kind: "repo" }

export type PatchNote =
  | { readonly kind: "binary" }
  | { readonly kind: "mode"; readonly from: string; readonly to: string }
  | { readonly kind: "rename"; readonly from: string; readonly to: string }
  | { readonly kind: "empty-file"; readonly change: "added" | "deleted" }
  | StubNote

const NOT_SHOWN = "Text not shown"
const REPO = "Separate repository"

export function stubLine(note: StubNote): string {
  if (note.kind === "repo") return REPO
  return note.kind === "large" ? `${NOT_SHOWN}: +${note.added} -${note.deleted}` : NOT_SHOWN
}

export function readStub(line: string): StubNote | null {
  if (line === REPO) return { kind: "repo" }
  if (line === NOT_SHOWN) return { kind: "unlisted" }
  const large = /^Text not shown: \+(\d+) -(\d+)$/.exec(line)
  return large ? { kind: "large", added: Number(large[1]), deleted: Number(large[2]) } : null
}

function quoted(path: string): string {
  const escaped = path.replace(/["\\\p{Cc}]/gu, (c) =>
    c === '"' || c === "\\" ? `\\${c}` : `\\${c.charCodeAt(0).toString(8).padStart(3, "0")}`,
  )
  return escaped === path ? path : `"${escaped}"`
}

export function stubPatch(path: string, note: StubNote): string {
  const mode = note.kind === "repo" ? "160000" : "100644"
  return `diff --git ${quoted(`a/${path}`)} ${quoted(`b/${path}`)}\nnew file mode ${mode}\n${stubLine(note)}\n`
}

function sidePath(field: string): string | null {
  const raw = field.replace(/\t[\s\S]*$/, "")
  if (raw === "/dev/null") return null
  const path = unquoteGitPath(raw)
  return path.startsWith("a/") || path.startsWith("b/") ? path.slice(2) : path
}

function headerPath(header: string): string {
  if (header.startsWith('"')) return sidePath(unquoteGitPath(header)) ?? header
  for (let i = header.indexOf(" b/"); i >= 0; i = header.indexOf(" b/", i + 1)) {
    const a = sidePath(header.slice(0, i))
    const b = sidePath(header.slice(i + 1))
    if (a != null && a === b) return b
  }
  const last = header.lastIndexOf(" b/")
  return (last >= 0 ? sidePath(header.slice(last + 1)) : null) ?? header
}

export function patchPath(line: string, was: string | null): string | null {
  if (line.startsWith("diff --git ")) return headerPath(line.slice(11))
  if (line.startsWith("rename to ")) return unquoteGitPath(line.slice(10))
  if (line.startsWith("copy to ")) return unquoteGitPath(line.slice(8))
  if (line.startsWith("--- ") || line.startsWith("+++ ")) return sidePath(line.slice(4)) ?? was
  return was
}
