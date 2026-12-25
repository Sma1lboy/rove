import type { DaemonTask, TaskPRStatus } from "../contracts/contracts.ts"
import type { WorkflowStep } from "../contracts/workflow-contracts.ts"
import { canonicalPrUrl } from "../pr/session-prs.ts"
import type { KnownPr, WorkflowHost } from "./host.ts"

const PR_LINK = /https?:\/\/(?:www\.)?github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/gi

function prOf(status: TaskPRStatus | undefined, url = status?.url): KnownPr[] {
  const name = url ?? (status?.number === undefined ? undefined : `#${status.number}`)
  if (name === undefined) return []
  return [{ name, state: status?.lifecycle ?? "unknown", ...(status?.headSha ? { headSha: status.headSha } : {}) }]
}

export function prsOfTask(task: Pick<DaemonTask, "prStatus" | "extraRepos" | "sessionPrs">): KnownPr[] {
  return [
    ...prOf(task.prStatus),
    ...(task.extraRepos ?? []).flatMap((repo) => prOf(repo.prStatus)),
    ...(task.sessionPrs ?? []).flatMap((pr) => prOf(pr.status, pr.url)),
  ]
}

const prsInText = (text: string): KnownPr[] =>
  [...text.matchAll(PR_LINK)].map(([link]) => ({ name: canonicalPrUrl(link) ?? link, state: "unknown" }))

async function prsOf(host: WorkflowHost, step: WorkflowStep, reports: boolean): Promise<KnownPr[]> {
  const taskId = step.taskId ?? ""
  try {
    const rows = reports ? await host.deliveries(taskId, step.machine) : []
    const texts = rows.flatMap((row) => (row.report ? [row.report.summary, ...row.report.evidence] : []))
    return [...(await host.pullRequests(taskId, step.machine)), ...texts.flatMap(prsInText)]
  } catch {
    return [{ name: `the pull requests of session ${taskId}`, state: "not readable" }]
  }
}

export async function knownPrs(
  host: WorkflowHost,
  earlier: readonly WorkflowStep[],
  sameTree: readonly WorkflowStep[],
): Promise<KnownPr[]> {
  const steps = [...new Set([...earlier, ...sameTree])].filter((step) => step.taskId)
  const found = (await Promise.all(steps.map((step) => prsOf(host, step, earlier.includes(step))))).flat()
  const byName = new Map<string, KnownPr>()
  for (const pr of found) {
    const key = pr.name.toLowerCase()
    const known = byName.get(key)
    if (!known || (known.state === "unknown" && pr.state !== "unknown")) byName.set(key, pr)
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export const prText = (prs: readonly KnownPr[]): string => prs.map((pr) => `${pr.name} (${pr.state})`).join(", ")

export function mergedAs(prs: readonly KnownPr[], head: string | null): boolean {
  if (!head) return false
  return prs.some(
    ({ state, headSha }) => state === "merged" && !!headSha && (headSha.startsWith(head) || head.startsWith(headSha)),
  )
}
