import { projectLabel } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { cloneLabel } from "./new-session-remote.ts"
import { isAbsolutePath } from "./new-task-paths.ts"

export interface ComposerEngine {
  readonly id: string
  readonly models?: ReadonlyArray<{ readonly id: string; readonly label?: string }> | null
  readonly acceptsModel?: boolean
  readonly installed?: boolean
  readonly ready?: boolean
  readonly enabled?: boolean
}

export function offeredEngines<
  E extends { readonly id: string; readonly enabled?: boolean; readonly installed?: boolean },
>(engines: readonly E[], keep?: string): E[] {
  return engines.filter((e) => (e.enabled !== false && e.installed !== false) || e.id === keep)
}

export function defaultEngineId(
  offered: readonly { readonly id: string; readonly ready?: boolean }[],
  preferred?: string,
): string {
  return (offered.find((e) => e.id === preferred) ?? offered.find((e) => e.ready !== false) ?? offered[0])?.id ?? ""
}

export interface Choice {
  readonly id: string
  readonly label: string
}

export function modelChoices(engine: ComposerEngine | undefined, defaultLabel: string): readonly Choice[] {
  if (!engine || engine.acceptsModel === false) return []
  return [{ id: "", label: defaultLabel }, ...(engine.models ?? []).map((m) => ({ id: m.id, label: m.label ?? m.id }))]
}

export function modelChipLabel(models: readonly Choice[], model: string, defaultLabel: string): string {
  return model ? (models.find((m) => m.id === model)?.label ?? model) : defaultLabel
}

export function toggleEngine(ids: readonly string[], id: string): readonly string[] {
  if (!ids.includes(id)) return [...ids, id]
  return ids.length > 1 ? ids.filter((e) => e !== id) : ids
}

export function engineChipLabel(names: readonly string[]): string {
  const [first, second, ...rest] = names
  if (!first || !second) return first ?? ""
  return rest.length > 0 ? `${first} + ${second} +${rest.length}` : `${first} + ${second}`
}

export function partialRoundId(err: unknown): string | undefined {
  if (!(err instanceof Error) || !("code" in err) || err.code !== "PARTIAL_FANOUT") return undefined
  const detail = "detail" in err && err.detail && typeof err.detail === "object" ? err.detail : undefined
  return detail && "groupId" in detail && typeof detail.groupId === "string" && detail.groupId
    ? detail.groupId
    : undefined
}

export const REPO_CAP = 8

export function repoChipLabel(
  repos: readonly string[],
  clones: readonly string[] = [],
  known: readonly string[] = [],
): string {
  const [primary, ...rest] = repos
  if (primary) {
    const extra = rest.length + clones.length
    const name = projectLabel(primary, [...known, ...rest])
    return extra > 0 ? `${name} +${extra}` : name
  }
  const [first, ...more] = clones
  if (!first) return ""
  const name = cloneLabel(first)
  return more.length > 0 ? `${name} +${more.length}` : name
}

export function startsInPlace(worktree: boolean, plain: boolean, picked: number): boolean {
  return (!worktree || plain) && picked === 1
}

export function toggleRepo(repos: readonly string[], path: string, cap: number = REPO_CAP): readonly string[] {
  if (repos.includes(path)) return repos.filter((r) => r !== path)
  return repos.length >= cap ? repos : [...repos, path]
}

export function digitRow(key: string, count: number): number | null {
  if (!/^[1-9]$/.test(key)) return null
  const index = Number(key) - 1
  return index < count ? index : null
}

export function canDismissNewSession(
  e: {
    readonly key: string
    readonly keyCode?: number
    readonly defaultPrevented: boolean
    readonly isComposing: boolean
    readonly altKey: boolean
    readonly ctrlKey: boolean
    readonly metaKey: boolean
    readonly shiftKey: boolean
  },
  state: {
    readonly empty: boolean
    readonly busy: boolean
    readonly overlayOpen: boolean
    readonly targetHasText: boolean
  },
): boolean {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.keyCode === 229) return false
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false
  return state.empty && !state.busy && !state.overlayOpen && !state.targetHasText
}

export interface StartRepo {
  readonly repo: string
  readonly baseRef: string
}

export interface StartInput {
  readonly repos: readonly StartRepo[]
  readonly branch: string
  readonly engine: string
  readonly commandFrom?: string
  readonly engines?: readonly string[]
  readonly prompt: string
  readonly at?: Date
  readonly model: string
  readonly clones?: readonly string[]
}

export interface SpawnReply {
  readonly taskIds: string[]
  readonly groupId?: string
  readonly machine?: string
  readonly pendingStartId?: string
}

export function spawnArgs(input: StartInput): Record<string, unknown> {
  const [primary, ...extras] = input.repos
  const clones = input.clones ?? []
  if (!primary && clones.length === 0) throw new Error("no repo")
  const title = input.at ? deriveTitleFromPrompt(input.prompt) : ""
  const compare = (input.engines?.length ?? 0) > 1
  return {
    ...(primary ? { repo: primary.repo } : {}),
    ...(primary?.baseRef ? { baseBranch: primary.baseRef } : {}),
    ...(extras.length > 0
      ? { extraRepos: extras.map((e) => ({ repo: e.repo, ...(e.baseRef ? { baseRef: e.baseRef } : {}) })) }
      : {}),
    ...(clones.length > 0 ? { clones } : {}),
    ...(!compare && input.repos.length + clones.length > 1 && input.branch ? { branch: input.branch } : {}),
    ...(input.at
      ? { scheduleAt: input.at.toISOString(), schedulePrompt: input.prompt }
      : input.prompt
        ? { prompt: input.prompt }
        : {}),
    ...(title ? { title } : {}),
    ...(compare ? { agents: (input.engines ?? []).map((id) => `${id}:1`).join(",") } : {}),
    ...(!compare && input.engine ? { engine: input.engine } : {}),
    ...(!compare && input.engine && input.commandFrom ? { commandFrom: input.commandFrom } : {}),
    ...(!compare && input.model ? { model: input.model } : {}),
  }
}

type Request = <T>(op: string, args?: Record<string, unknown>) => Promise<T>

export async function startUngrouped(
  request: Request,
  engine: string,
  message: string,
  model = "",
  onOpening?: (taskId: string) => () => void,
): Promise<string> {
  const pick = engine ? { engine } : {}
  const title = message.trim() ? deriveTitleFromPrompt(message) : ""
  const { taskId } = await request<{ taskId: string }>("task.openScratch", {
    ...pick,
    ...(model ? { model } : {}),
    ...(title ? { title } : {}),
  })
  const release = onOpening?.(taskId)
  try {
    await request("tab.new", { taskId, kind: "engine", ...pick, prompt: message.trim() })
    return taskId
  } finally {
    release?.()
  }
}

export async function startInCheckout(
  request: Request,
  repo: string,
  engine: string,
  prompt: string,
  message: string = prompt.trim(),
  at?: Date,
  model = "",
  onLaunch: (id: string) => void = () => {},
  onOpening?: (taskId: string) => () => void,
): Promise<string | undefined> {
  const pick = engine ? { engine } : {}
  const title = prompt.trim() ? deriveTitleFromPrompt(prompt) : ""
  const clone = isAbsolutePath(repo) ? undefined : repo
  const { taskId, pendingStartId } = await request<{ taskId?: string; pendingStartId?: string }>("task.openCheckout", {
    ...(clone ? { clones: [clone], ...(at ? {} : { prompt: message }) } : { repo }),
    ...pick,
    ...(title ? { title } : {}),
    ...(model ? { model } : {}),
    ...(at ? { scheduleAt: at.toISOString(), schedulePrompt: message } : {}),
  })
  if (pendingStartId && !at) onLaunch(pendingStartId)
  if (at || !taskId) return undefined
  const release = onOpening?.(taskId)
  try {
    await request("tab.new", { taskId, kind: "engine", ...pick, prompt: message })
    return taskId
  } finally {
    release?.()
  }
}
