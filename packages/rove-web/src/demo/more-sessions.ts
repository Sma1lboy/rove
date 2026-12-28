const query = new URLSearchParams(globalThis.location?.search)
const CHILDREN = ["Invoice list query", "Cursor encoding", "Page size limit", "API docs", "Client SDK", "Load test"]
const WORK = ["Fix", "Speed up", "Document", "Test", "Rename", "Split", "Review", "Clean up"]
const PARTS = ["refund webhook", "invoice export", "login page", "search index", "billing report", "retry queue"]
const REPOS = ["payments-api", "storefront", "docs-site"]

const children = CHILDREN.map((title, i) => ({
  id: `T-WORK-${i + 1}`,
  kind: "task",
  status: i < 2 ? "in_progress" : "done",
  repo: "/work/payments-api",
  label: title,
  title,
  parentTaskId: "T-WORK",
  branch: `feat/pagination-${i + 1}`,
}))

const many = Array.from({ length: Math.min(Number(query.get("sessions")) || 0, 500) }, (_, i) => {
  const title = `${WORK[i % WORK.length]} ${PARTS[Math.floor(i / WORK.length) % PARTS.length]}`
  const repo = REPOS[i % REPOS.length]
  return {
    id: `T-MANY-${i}`,
    kind: "task",
    status: "done",
    repo: `/work/${repo}`,
    label: title,
    title,
    branch: `work/${i}`,
  }
})

export const moreSessions = [...(query.has("children") ? children : []), ...many]
