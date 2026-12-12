import { execFileSync } from "node:child_process"
import { dirname } from "node:path"
import { appendFeedback, readOutcomes } from "../packages/rove-core/src/verify/outcomes.ts"
import type { OutcomeRecord, ReviewFeedback } from "../packages/rove-core/src/verify/types.ts"

type Pull = {
  number: number
  headRefOid: string
  commits: { oid: string }[]
  mergedAt: string | null
  url: string
  statusCheckRollup: { name: string; conclusion: string; detailsUrl: string }[]
}

export function ciEvidence(row: OutcomeRecord, pr: Pull) {
  if (!row.head || row.branch === null || (!pr.commits.some((c) => c.oid === row.head) && row.head !== pr.headRefOid))
    return
  const gate = pr.statusCheckRollup.find((check) => check.name === "unit-gate")
  const status = row.head !== pr.headRefOid ? "superseded" : gate?.conclusion || "pending"
  const evidence = status === "superseded" ? pr.url : gate?.detailsUrl || pr.url
  const previous = row.feedback?.filter((e) => e.kind === "ci").at(-1)
  if (previous?.status === status && previous?.evidence === evidence && previous?.merged === !!pr.mergedAt) return
  return { kind: "ci" as const, pull: pr.number, status, evidence, merged: !!pr.mergedAt }
}

export function judgment(row: OutcomeRecord, kind: string, index: string, evidence: string) {
  if (!evidence?.trim() || !["fixed", "false-positive", "regression"].includes(kind))
    throw Error("Supply fixed, false-positive or regression and a commit, test result or URL")
  if (kind === "regression") return { kind, evidence } as const
  const finding = Number(index)
  if (!Number.isInteger(finding) || finding < 1 || finding > row.findingCount)
    throw Error("Choose a finding number starting at 1")
  return { kind: kind as "fixed" | "false-positive", finding, evidence }
}

if (import.meta.main) {
  const [command, id, kind, index, evidence] = process.argv.slice(2)
  const repo = dirname(
    execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" }).trim(),
  )
  const rows = readOutcomes({ repo, limit: 0 })
  function save(row: OutcomeRecord, item: Omit<ReviewFeedback, "outcomeId" | "at">) {
    const event = { ...item, outcomeId: row.id, at: new Date().toISOString() }
    appendFeedback(event)
    console.log(JSON.stringify(event))
  }
  if (command === "sync") {
    const pulls: Pull[] = JSON.parse(
      execFileSync(
        "gh",
        [
          "pr",
          "list",
          "--state",
          "all",
          "--limit",
          "50",
          "--json",
          "number,headRefOid,commits,mergedAt,url,statusCheckRollup",
        ],
        { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
      ),
    )
    for (const row of rows) {
      const pull =
        pulls.find((p) => p.headRefOid === row.head) ?? pulls.find((p) => p.commits.some((c) => c.oid === row.head))
      if (!pull) continue
      const item = ciEvidence(row, pull)
      if (item) save(row, item)
    }
  } else if (command === "mark") {
    const row = rows.find((r) => r.id === id)
    if (!row) throw Error("Unknown outcome in this repository")
    save(row, judgment(row, kind, index, evidence))
  } else throw Error("Use sync or mark ID fixed|false-positive|regression FINDING_NUMBER EVIDENCE")
}
