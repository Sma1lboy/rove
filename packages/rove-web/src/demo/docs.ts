import { createTwoFilesPatch } from "diff"
import type {
  DocChanges,
  DocExportPreview,
  DocSession,
  DocSharePreview,
  DocVersion,
  DocVersions,
} from "rove-bridge/protocol"
import type { DocList } from "../docs/doc-source.ts"

const DIR = "/Users/demo/.rove/docs/payments-api"
const RETRIES = `# Payment retries

A failed charge is tried again three times, then handed to a person. Changed the waits? Run the [release checklist](release-checklist.md).

| Attempt | Wait | Tells the customer |
| --- | --- | --- |
| 1 | 5 minutes | no |
| 2 | 1 hour | no |
| 3 | 1 day | by email |

## Open questions

- [x] Do refunds share the retry queue? No, they get their own.
- [ ] Who owns a charge after the third failure?

\`\`\`ts
export const WAITS = [5 * MINUTE, HOUR, DAY]
\`\`\`
`

const DRAFT = RETRIES.replace("by email", "no").replace(
  "- [x] Do refunds share the retry queue? No, they get their own.\n",
  "",
)
const VERSIONS: readonly (Pick<DocVersion, "id" | "action" | "by"> & { text: string; minutes: number })[] = [
  {
    id: 3,
    action: "edited",
    by: { kind: "session", taskId: "T-WORK", title: "Fix flaky refund webhook test" },
    text: RETRIES,
    minutes: 12,
  },
  { id: 2, action: "edited", by: { kind: "unknown" }, text: DRAFT.replace("1 hour", "2 hours"), minutes: 190 },
  { id: 1, action: "created", by: { kind: "person" }, text: DRAFT, minutes: 1500 },
]

const files = new Map([
  ["payment-retries.md", { text: RETRIES, minutes: 12 }],
  [
    "release-checklist.md",
    { text: "# Release checklist\n\n1. Run the webhook replay.\n2. Watch refunds for an hour.\n", minutes: 2900 },
  ],
])
const sessions: DocSession[] = [
  {
    taskId: "B-W1",
    tabId: "tab-1",
    title: "Fix flaky refund webhook test",
    tab: null,
    follow: { why: "edited", on: true, behind: false },
  },
  {
    taskId: "T-WAIT",
    tabId: "tab-1",
    title: "Verify refund webhook signatures",
    tab: null,
    follow: { why: "quoted", on: true, behind: true },
  },
  { taskId: "T-LAND", tabId: "tab-1", title: "Retry failed charges", tab: null, follow: null },
]
const trash = new Map<string, string>()

const rev = (text: string): string => `${text.length}:${[...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) | 0, 7)}`

export function demoDocs(op: string, args: Record<string, unknown>, now: number) {
  const name = String(args.name ?? "")
  const file = files.get(name)
  if (op === "doc.list") {
    if (args.taskId === "T-IDLE") return { dir: "/Users/demo/.rove/docs/marketing-site", docs: [] } satisfies DocList
    const docs = [...files].map(([key, { text, minutes }]) => ({
      name: key,
      path: `${DIR}/${key}`,
      size: text.length,
      modifiedAt: new Date(now - minutes * 60_000).toISOString(),
    }))
    return { dir: DIR, docs } satisfies DocList
  }
  if (op === "doc.read") {
    if (!file) return { doc: null }
    if (args.known === rev(file.text)) return { doc: { unchanged: true } }
    return { doc: { text: file.text, rev: rev(file.text), path: `${DIR}/${name}` } }
  }
  if (op === "doc.follows") return { sessions: name === "payment-retries.md" ? [...sessions] : [] }
  if (op === "doc.follow" || op === "doc.tell") {
    const at = sessions.findIndex((row) => row.taskId === args.taskId)
    const row = sessions[at]
    const was = row?.follow
    const on = op === "doc.tell" || args.on !== false
    if (row) sessions[at] = { ...row, follow: { why: was?.why ?? "notes", on, behind: false } }
    return op === "doc.tell" ? { delivered: true } : {}
  }
  if (op === "doc.history") {
    if (!name) return { docs: [] }
    const versions = VERSIONS.map(({ text, minutes, ...version }): DocVersion => {
      return { ...version, name, at: new Date(now - minutes * 60_000).toISOString(), rev: rev(text), size: text.length }
    })
    return { doc: { name, deleted: false, versions } satisfies DocVersions }
  }
  if (op === "doc.changes") {
    const at = VERSIONS.findIndex((version) => version.id === args.to)
    const before = VERSIONS[at + 1]
    const patch = createTwoFilesPatch(name, name, before?.text ?? "", VERSIONS[at]?.text ?? "")
    return { from: before?.id ?? null, to: Number(args.to), sections: [], patch } satisfies DocChanges
  }
  if (op === "doc.restoreVersion") {
    const text = VERSIONS.find((version) => version.id === args.version)?.text ?? ""
    files.set(name, { text, minutes: 0 })
    return { rev: rev(text), name, replaced: 3 }
  }
  if (op === "doc.exportPreview") {
    const patch = createTwoFilesPatch(name, name, DRAFT, file?.text ?? "")
    return { path: `/work/payments-api/docs/${name}`, rev: "new", base: "old", patch } satisfies DocExportPreview
  }
  if (op === "doc.export") return { rev: "new" }
  if (op === "doc.sharePreview") {
    const html = `<body style="font:16px/1.6 system-ui;padding:24px"><h1>Payment retries</h1><p>A failed charge is tried again three times, then handed to a person.</p>`
    const server = "https://pages.example.com"
    return { rev: "r", title: "Payment retries", html, missing: [], server, page: null } satisfies DocSharePreview
  }
  if (op === "doc.share") {
    const url = "https://pages.example.com/s/payment-retries-4f1c"
    return { page: { url, round: 1, publishedAt: new Date(now).toISOString() } }
  }
  if (op === "doc.import") {
    files.set(name, { text: `# ${name}\n`, minutes: 0 })
    return { name, path: `${DIR}/${name}` }
  }
  if (op === "doc.write" || op === "doc.create") {
    const text = String(args.text ?? "")
    files.set(name, { text, minutes: 0 })
    return op === "doc.create" ? { name, path: `${DIR}/${name}` } : { rev: rev(text) }
  }
  if (op === "doc.rename" && file) {
    files.delete(String(args.name))
    files.set(String(args.to), file)
    return { name: args.to }
  }
  if (op === "doc.remove" && file) {
    trash.set(name, file.text)
    files.delete(name)
    return { trash: name }
  }
  const kept = String(args.trash ?? "")
  files.set(kept, { text: trash.get(kept) ?? "", minutes: 0 })
  return { name: kept }
}
