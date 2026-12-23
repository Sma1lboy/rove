import { descendantIds, loopsBack } from "@sma1lboy/rove-client/sidebar/tree-relations.ts"
import { fuzzyMatch } from "@sma1lboy/rove-core/lib/pure/display/fuzzy.ts"
import { prMatches } from "@sma1lboy/rove-core/lib/pure/pr/pr-query.ts"
import { mergedProjectLabel, repoFolder } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import type { TabRow, TaskRow } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { attemptLabels, roundKey, roundTitle, roundsAmong } from "./rail-rounds.ts"
import type { RailState } from "./rail-states.ts"
import type { WorkspaceViews } from "./rail-views.ts"

export type SortMode = "default" | "recent" | "activity" | "attention" | "name"
export const SORT_MODES: readonly SortMode[] = ["activity", "recent", "attention", "name", "default"]

export interface ProjectGroup {
  readonly repo: string
  readonly label: string
  readonly tasks: readonly TaskRow[]
  readonly repoId?: string
  readonly key?: string
  readonly machine?: string
  readonly noProject?: true
}

interface Remote {
  readonly machine?: string
}

export interface RowFold {
  readonly count: number
  readonly collapsed: boolean
  readonly descendantIds: readonly string[]
}

export type NavRow =
  | (Remote & {
      readonly id: string
      readonly kind: "project"
      readonly repo: string
      readonly label: string
      readonly noProject?: true
    })
  | (Remote & {
      readonly id: string
      readonly kind: "task"
      readonly task: TaskRow
      readonly depth: number
      readonly level?: number
      readonly fold?: RowFold
      readonly attempt?: string
      readonly orphan?: true
    })
  | (Remote & {
      readonly id: string
      readonly kind: "round"
      readonly groupId: string
      readonly title: string
      readonly tasks: readonly TaskRow[]
      readonly depth: number
    })
  | (Remote & {
      readonly id: string
      readonly kind: "state"
      readonly state: RailState
      readonly label: string
      readonly parent?: string
    })
  | (Remote & {
      readonly id: string
      readonly kind: "pane"
      readonly task: TaskRow
      readonly tab: TabRow
      readonly leaf: string
      readonly label: string
      readonly depth: number
    })

export const AUTO_FOLD_CHILDREN = 5

export interface FoldState {
  readonly folded: ReadonlySet<string>
  readonly opened: ReadonlySet<string>
  readonly selectedId?: string
}

const NO_FOLDS: FoldState = { folded: new Set(), opened: new Set() }

const STAMP_CACHE_MAX = 1024
const stampCache = new Map<string, number>()

const stamp = (iso: string | undefined): number => {
  if (!iso) return 0
  const cached = stampCache.get(iso)
  if (cached !== undefined) return cached
  const parsed = Date.parse(iso)
  const value = Number.isFinite(parsed) ? parsed : 0
  if (stampCache.size >= STAMP_CACHE_MAX) stampCache.clear()
  stampCache.set(iso, value)
  return value
}
const taskTime = (task: TaskRow): number => stamp(task.updatedAt ?? task.createdAt)
const createdTime = (task: TaskRow): number => stamp(task.createdAt)
const compareNewest = (a: TaskRow, b: TaskRow): number => createdTime(b) - createdTime(a) || b.id.localeCompare(a.id)
const activityTime = (task: TaskRow): number => task.activity?.since ?? taskTime(task)
const compareActivity = (a: TaskRow, b: TaskRow): number =>
  activityTime(b) - activityTime(a) || b.id.localeCompare(a.id)
const compareRecent = (a: TaskRow, b: TaskRow): number => taskTime(b) - taskTime(a) || b.id.localeCompare(a.id)
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })
const compareName = (a: TaskRow, b: TaskRow): number =>
  collator.compare(a.label.trim(), b.label.trim()) || a.id.localeCompare(b.id)
const compareAttention = (a: TaskRow, b: TaskRow): number => a.rank - b.rank || compareRecent(a, b)

const COMPARE: Record<SortMode, ((a: TaskRow, b: TaskRow) => number) | null> = {
  default: null,
  recent: compareNewest,
  activity: compareActivity,
  attention: compareAttention,
  name: compareName,
}

export const NO_PROJECT_KEY = "~scratch"
export const BOTS_KEY = "~bots"

export const isNoProject = (task: TaskRow): boolean => isUngrouped(task)

export const projectName = (task: Pick<TaskRow, "repo" | "connector">): string =>
  isBot(task) ? t("bots.group") : repoFolder(task.repo)

export function projectNamer(tasks: readonly TaskRow[]): (task: TaskRow) => string {
  const keyOf = (task: TaskRow) => task.repoId ?? `${task.machine?.id ?? ""}\0${task.repo}`
  const own = (task: TaskRow) => !isBot(task) && !isNoProject(task)
  const projects = new Map<string, TaskRow>()
  for (const task of tasks) if (own(task) && !projects.has(keyOf(task))) projects.set(keyOf(task), task)
  const all = [...projects.values()]
  return (task) => (own(task) ? mergedProjectLabel(projects.get(keyOf(task)) ?? task, all) : projectName(task))
}

export function childrenFixed(sorted: readonly TaskRow[]): TaskRow[] {
  const ids = new Set(sorted.map((task) => task.id))
  const isChild = (task: TaskRow) => task.parentTaskId !== undefined && ids.has(task.parentTaskId)
  const oldest = (a: TaskRow, b: TaskRow) => createdTime(a) - createdTime(b) || a.id.localeCompare(b.id)
  return [...sorted.filter((task) => !isChild(task)), ...sorted.filter(isChild).sort(oldest)]
}

export function orderTasks(tasks: readonly TaskRow[], sort: SortMode): TaskRow[] {
  const cmp = headFirst(COMPARE[sort])
  const sorted = [...tasks].sort((a, b) => cmp(a, b) || byOrder(a, b))
  return sort === "activity" ? childrenFixed(sorted) : sorted
}
export function groupByProject(tasks: readonly TaskRow[], sort: SortMode = "default"): ProjectGroup[] {
  const ordered = [...tasks].sort((a, b) => (a.order ?? a.rank) - (b.order ?? b.rank))
  const groups = new Map<string, TaskRow[]>()
  for (const task of ordered) {
    const bucket = isNoProject(task) ? NO_PROJECT_KEY : task.repo
    const list = groups.get(bucket)
    if (list) list.push(task)
    else groups.set(bucket, [task])
  }
  const compare = COMPARE[sort]
  const built = [...groups].map(([bucket, rows]): ProjectGroup => {
    const sorted = sort === "activity" ? childrenFixed(rows.sort(headFirst(compare))) : rows.sort(headFirst(compare))
    if (bucket === NO_PROJECT_KEY && rows.every(isNoProject)) {
      return { repo: "", label: t("rail.noProject"), tasks: sorted, key: NO_PROJECT_KEY, noProject: true }
    }
    const repoId = rows.find((task) => task.repoId)?.repoId
    return {
      repo: bucket,
      label: repoFolder(bucket),
      tasks: sorted,
      ...(repoId ? { repoId } : {}),
    }
  })
  return [...built.filter((group) => group.noProject), ...built.filter((group) => !group.noProject)]
}

const tier = (task: TaskRow): number => (task.pinned ? 0 : 1)
const byOrder = (a: TaskRow, b: TaskRow): number => (a.order ?? a.rank) - (b.order ?? b.rank)

const headFirst =
  (compare: ((a: TaskRow, b: TaskRow) => number) | null) =>
  (a: TaskRow, b: TaskRow): number =>
    tier(a) - tier(b) || (a.pinned ? byOrder(a, b) : compare ? compare(a, b) : 0)

export const MAX_ROW_DEPTH = 3

export function indexChildren(groups: readonly ProjectGroup[]): {
  children: ReadonlyMap<string, readonly TaskRow[]>
  nested: ReadonlySet<string>
} {
  const byId = new Map<string, TaskRow>()
  for (const group of groups) for (const task of group.tasks) byId.set(task.id, task)
  const children = new Map<string, TaskRow[]>()
  const nested = new Set<string>()
  for (const task of byId.values()) {
    const parent = task.parentTaskId
    if (parent === undefined || !byId.has(parent) || loopsBack(task, byId)) continue
    nested.add(task.id)
    const siblings = children.get(parent)
    if (siblings) siblings.push(task)
    else children.set(parent, [task])
  }
  return { children, nested }
}

function isFolded(id: string, childCount: number, descendants: readonly string[], fold: FoldState): boolean {
  if (fold.folded.has(id)) return true
  if (fold.opened.has(id) || childCount <= AUTO_FOLD_CHILDREN) return false
  return fold.selectedId === undefined || !descendants.includes(fold.selectedId)
}

export function navRows(
  groups: readonly ProjectGroup[],
  query = "",
  fold: FoldState = NO_FOLDS,
  base = 0,
  rounds = true,
): NavRow[] {
  const q = query.trim()
  const hit = (...fields: string[]) => fields.some((f) => f !== "" && fuzzyMatch(q, f))
  const { children, nested } = indexChildren(groups)
  const rows: NavRow[] = []
  for (const group of groups) {
    const projectHit = q === "" || hit(group.label)
    const head: Remote = group.machine === undefined ? {} : { machine: group.machine }
    const key = group.key ?? group.repo
    const selfHitMemo = new Map<string, boolean>()
    const selfHit = (task: TaskRow): boolean => {
      if (projectHit) return true
      const cached = selfHitMemo.get(task.id)
      if (cached !== undefined) return cached
      const matched =
        hit(task.label, task.title, task.branch, projectName(task)) ||
        prMatches(q, [task.pr, ...(task.sessionPrs ?? [])])
      selfHitMemo.set(task.id, matched)
      return matched
    }
    const hasHitMemo = new Map<string, boolean>()
    const hasHit = (task: TaskRow): boolean => {
      if (projectHit) return true
      const cached = hasHitMemo.get(task.id)
      if (cached !== undefined) return cached
      const matched = selfHit(task) || (children.get(task.id) ?? []).some(hasHit)
      hasHitMemo.set(task.id, matched)
      return matched
    }
    const push = (out: NavRow[], task: TaskRow, generation: number, inherited = false, attempt?: string): void => {
      const level = generation + 1
      const remote: Remote = task.machine ? { machine: task.machine.id } : {}
      const kids = children.get(task.id)
      const ids = kids ? descendantIds(children, task.id) : []
      const folded = kids !== undefined && q === "" && isFolded(task.id, kids.length, ids, fold)
      out.push({
        id: task.id,
        kind: "task",
        task,
        depth: Math.min(level, MAX_ROW_DEPTH),
        ...(level > MAX_ROW_DEPTH ? { level } : {}),
        ...(kids ? { fold: { count: ids.length, collapsed: folded, descendantIds: ids } } : {}),
        ...(attempt === undefined ? {} : { attempt }),
        ...remote,
      })
      const open = inherited || selfHit(task)
      if (folded) return
      pushAll(
        out,
        (kids ?? []).filter((child) => open || hasHit(child)),
        generation + 1,
        open,
      )
    }
    const pushAll = (out: NavRow[], siblings: readonly TaskRow[], generation: number, inherited: boolean): void => {
      const byRound = rounds ? roundsAmong(siblings) : new Map<string, TaskRow[]>()
      const placed = new Set<string>()
      for (const task of siblings) {
        const key = roundKey(task)
        const members = key === null ? undefined : byRound.get(key)
        if (key === null || !members) {
          push(out, task, generation, inherited)
          continue
        }
        if (placed.has(key)) continue
        placed.add(key)
        const first = members[0]
        if (!first) continue
        const level = generation + 1
        out.push({
          id: `round:${first.machine?.id ?? ""}:${first.groupId}`,
          kind: "round",
          groupId: first.groupId ?? "",
          title: roundTitle(members),
          tasks: members,
          depth: Math.min(level, MAX_ROW_DEPTH),
          ...(first.machine ? { machine: first.machine.id } : {}),
        })
        const labels = first.groupTitle ? new Map<string, string>() : attemptLabels(members)
        for (const member of members) push(out, member, generation + 1, inherited, labels.get(member.id))
      }
    }
    const under: NavRow[] = []
    pushAll(
      under,
      group.tasks.filter((task) => !nested.has(task.id) && hasHit(task)),
      base,
      false,
    )
    if (under.length === 0 && !projectHit) continue
    rows.push(
      {
        id: `project:${key}`,
        kind: "project",
        repo: group.repo,
        label: group.label,
        ...(group.noProject ? { noProject: true as const } : {}),
        ...head,
      },
      ...under,
    )
  }
  return rows
}

export interface RailInput {
  readonly tasks: readonly TaskRow[]
  readonly remote: readonly TaskRow[]
  readonly machines: readonly { readonly alias: string; readonly hostLabel: string }[]
  readonly sort: SortMode
  readonly query: string
  readonly fold?: FoldState
  readonly views?: WorkspaceViews
  readonly pins?: readonly string[]
}

function connectorLabel(project: ProjectGroup): string | null {
  const id = project.tasks.find((task) => task.connector)?.connector
  if (id === "bot") return t("bots.group")
  return id === "weixin" || id === "lark" || id === "inbox" ? t(`rail.connector.${id}`) : null
}

const newest = (group: ProjectGroup, time = createdTime): number => Math.max(0, ...group.tasks.map(time))

interface Part {
  readonly group: ProjectGroup
  readonly machine?: string
}

type Project = ProjectGroup

export function railRows(input: RailInput): { rows: NavRow[]; groups: ProjectGroup[] } {
  const tasks = input.tasks.filter((task) => !task.routine)
  const remote = input.remote.filter((task) => !task.routine)
  const parts: Part[] = [
    ...groupByProject(tasks, input.sort).map((group) => ({ group })),
    ...input.machines.flatMap((machine) =>
      groupByProject(
        remote.filter((task) => task.machine?.id === machine.alias),
        input.sort,
      ).map((group) => ({ group, machine: machine.alias })),
    ),
  ]
  const buckets = new Map<string, Part[]>()
  for (const part of parts) {
    const { repoId, repo } = part.group
    const key = part.group.noProject
      ? NO_PROJECT_KEY
      : part.group.tasks.some(isBot)
        ? BOTS_KEY
        : (repoId ?? (part.machine === undefined ? repo : `${part.machine}\0${repo}`))
    const bucket = buckets.get(key)
    if (bucket) bucket.push(part)
    else buckets.set(key, [part])
  }
  const compare = COMPARE[input.sort]
  const projectOf = new Map<Part, Project>()
  const projects: Project[] = []
  for (const [key, bucket] of buckets) {
    const head = bucket[0]
    if (!head) continue
    const all = bucket.flatMap((part) => part.group.tasks)
    const noProject = head.group.noProject === true
    const own = input.views?.[`project:${key}`]?.sort
    const project: Project = {
      repo: head.group.repo,
      label: noProject ? head.group.label : "",
      key,
      tasks:
        key === BOTS_KEY
          ? all
          : own !== undefined
            ? orderTasks(all, own)
            : bucket.length === 1
              ? head.group.tasks
              : all.sort(headFirst(compare)),
      ...(head.group.repoId ? { repoId: head.group.repoId } : {}),
      ...(head.machine === undefined || noProject ? {} : { machine: head.machine }),
      ...(noProject ? { noProject: true as const } : {}),
    }
    projects.push(project)
    for (const part of bucket) projectOf.set(part, project)
  }
  const fixed = (project: Project): string | null => (project.noProject ? project.label : connectorLabel(project))
  const byDirectory = projects.filter((project) => fixed(project) === null)
  const labels = new Map(
    projects.map((project) => [project, fixed(project) ?? mergedProjectLabel(project, byDirectory)]),
  )
  const labelled = projects.map((project) => ({ ...project, label: labels.get(project) ?? project.label }))
  const connectorOf = new Map<Project, number>()
  const newestOf = new Map<Project, number>()
  for (const project of labelled) {
    connectorOf.set(
      project,
      project.key === BOTS_KEY ? -1 : Number(project.tasks.some((task) => task.connector !== undefined)),
    )
    if (input.sort === "recent") newestOf.set(project, newest(project))
    else if (input.sort === "activity") newestOf.set(project, newest(project, activityTime))
  }
  labelled.sort(
    (a, b) =>
      Number(b.key === BOTS_KEY) - Number(a.key === BOTS_KEY) ||
      Number(b.noProject === true) - Number(a.noProject === true) ||
      (connectorOf.get(a) ?? 0) - (connectorOf.get(b) ?? 0) ||
      (input.sort === "recent" || input.sort === "activity"
        ? (newestOf.get(b) ?? 0) - (newestOf.get(a) ?? 0)
        : input.sort === "name"
          ? collator.compare(a.label, b.label)
          : 0),
  )
  const rows = navRows(labelled, input.query, input.fold)
  const groups = parts
    .filter((part) => part.machine === undefined)
    .map((part) => {
      const project = projectOf.get(part)
      return { ...part.group, label: (project && labels.get(project)) ?? part.group.label }
    })
  return { rows, groups }
}

export function tabLabel(tab: TabRow): string {
  return tab.title ?? tab.engineName ?? (tab.kind === "engine" ? t("tab.engine") : t("tab.shell"))
}

export type TaskNavRow = Extract<NavRow, { kind: "task" }>

const bodyDepth = (row: NavRow): number =>
  row.kind === "task" || row.kind === "pane" || row.kind === "round" ? row.depth : 0

function peekRows(body: readonly NavRow[], keep: (row: TaskNavRow) => boolean): NavRow[] {
  const kept = new Set<NavRow>()
  let taskKept = false
  for (const row of body) {
    if (row.kind === "task") taskKept = keep(row)
    if ((row.kind === "task" || row.kind === "pane") && taskKept) kept.add(row)
  }
  body.forEach((row, i) => {
    if (row.kind !== "round") return
    for (let j = i + 1; j < body.length && bodyDepth(body[j] as NavRow) > row.depth; j++)
      if (kept.has(body[j] as NavRow)) return void kept.add(row)
  })
  const stack: number[] = []
  const out: NavRow[] = []
  for (const row of body) {
    if (!kept.has(row) || row.kind === "project" || row.kind === "state") continue
    while (stack.length > 0 && (stack.at(-1) ?? 0) >= row.depth) stack.pop()
    const depth = stack.length + 1
    stack.push(row.depth)
    if (depth === row.depth) out.push(row)
    else if (row.kind === "task") {
      const { level: _level, ...rest } = row
      out.push({ ...rest, depth, orphan: true })
    } else out.push({ ...row, depth })
  }
  return out
}

export function foldProjects(
  rows: readonly NavRow[],
  collapsed: ReadonlySet<string>,
  keep?: (row: TaskNavRow) => boolean,
): readonly NavRow[] {
  if (collapsed.size === 0) return rows
  const out: NavRow[] = []
  let hiding = false
  let hidingSection = false
  let peek: NavRow[] | null = null
  const flush = () => {
    if (peek && keep) out.push(...peekRows(peek, keep))
    peek = null
  }
  for (const row of rows) {
    if (row.kind === "state" && row.parent !== undefined) {
      hidingSection = collapsed.has(row.id)
      if (!hiding) out.push(row)
      continue
    }
    if (row.kind === "project" || row.kind === "state") {
      flush()
      hiding = collapsed.has(row.id)
      hidingSection = false
      if (hiding && keep && row.kind === "project" && row.id !== `project:${BOTS_KEY}`) peek = []
      out.push(row)
      continue
    }
    if (peek) peek.push(row)
    else if (!hiding && !hidingSection) out.push(row)
  }
  flush()
  return out
}
