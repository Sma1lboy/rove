import { isPlaceholderDerivedBranch } from "./title.ts"

const TYPE_PREFIXES = new Set([
  "feat",
  "feature",
  "fix",
  "bugfix",
  "hotfix",
  "chore",
  "docs",
  "doc",
  "refactor",
  "test",
  "tests",
  "ci",
  "build",
  "perf",
  "style",
  "revert",
  "release",
])

const BRAND_TOKENS = new Set(["rove"])

export type BranchStyle = { readonly kind: "bare" } | { readonly kind: "typed"; readonly defaultPrefix: string }

export function inferBranchStyle(names: readonly string[]): BranchStyle {
  const typed = new Map<string, number>()
  let bare = 0
  for (const raw of new Set(names)) {
    const name = raw.trim()
    if (!name || name === "HEAD") continue
    const slash = name.indexOf("/")
    if (slash === -1) {
      bare += 1
      continue
    }
    const prefix = name.slice(0, slash)
    if (TYPE_PREFIXES.has(prefix)) typed.set(prefix, (typed.get(prefix) ?? 0) + 1)
  }
  let typedTotal = 0
  for (const n of typed.values()) typedTotal += n
  if (typedTotal === 0 || typedTotal < bare) return { kind: "bare" }
  let best = ""
  let bestN = 0
  for (const [prefix, n] of typed) {
    if (n > bestN || (n === bestN && (best === "" || prefix < best))) {
      best = prefix
      bestN = n
    }
  }
  return { kind: "typed", defaultPrefix: best }
}

function slugTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .split("-")
    .filter((t) => t.length > 0 && !BRAND_TOKENS.has(t))
}

function capSlug(tokens: readonly string[]): string {
  let slug = ""
  for (const token of tokens) {
    const candidate = slug ? `${slug}-${token}` : token
    if (candidate.length > 32) return slug || token.slice(0, 32)
    slug = candidate
  }
  return slug
}

const nameOf = (tokens: readonly string[], taskId: string): string => {
  const slug = capSlug(tokens)
  return /[a-z]/.test(slug) ? slug : identitySlug(taskId)
}

function identitySlug(taskId: string): string {
  return `task-${taskId.slice(-6).toLowerCase()}`
}

export function deriveConventionBranch(title: string, style: BranchStyle, taskId: string): string {
  const tokens = slugTokens(title)
  if (style.kind === "typed") {
    const first = tokens[0]
    const prefix = first !== undefined && TYPE_PREFIXES.has(first) ? (tokens.shift() as string) : style.defaultPrefix
    return `${prefix}/${nameOf(tokens, taskId)}`
  }
  return nameOf(tokens, taskId)
}

export function isDerivedBranch(branch: string, title: string, taskId: string): boolean {
  const last = branch.slice(branch.lastIndexOf("/") + 1)
  const identity = identitySlug(taskId)
  const names = [last, last.replace(/-\d\d?$/, ""), last.replace(identity.slice(4), "")]
  const [first = "", ...rest] = slugTokens(title)
  const slugs = [identity, capSlug([first, ...rest]), TYPE_PREFIXES.has(first) ? capSlug(rest) : ""]
  return names.some((name) => name !== "" && slugs.includes(name)) || /^\d+(?:-\d+)*$/.test(last)
}

interface NamedTask {
  readonly id: string
  readonly branch: string
  readonly title: string
  readonly label: string
}

export function chosenBranch(task: NamedTask | undefined): string {
  if (!task?.branch || isPlaceholderDerivedBranch(task.branch, task.id)) return ""
  return isDerivedBranch(task.branch, task.title || task.label, task.id) ? "" : task.branch
}

export function uniqueBranchName(base: string, taken: ReadonlySet<string>, taskId: string): string {
  const dirs = new Set<string>()
  for (const name of taken) {
    for (let i = name.indexOf("/"); i > 0; i = name.indexOf("/", i + 1)) dirs.add(name.slice(0, i))
  }
  const isFree = (name: string) => !taken.has(name) && !dirs.has(name)
  const segments = base.split("/")
  const nestedUnderTaken = segments.slice(0, -1).some((_, i) => taken.has(segments.slice(0, i + 1).join("/")))
  const root = nestedUnderTaken ? segments.join("-") : base
  if (isFree(root)) return root
  for (let n = 2; n <= 99; n += 1) {
    const candidate = `${root}-${n}`
    if (isFree(candidate)) return candidate
  }
  return `${root}-${taskId.slice(-6).toLowerCase()}`
}
