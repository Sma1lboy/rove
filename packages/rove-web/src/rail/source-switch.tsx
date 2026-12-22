import { t, useLocale } from "../i18n/index.ts"
import { type IssuesSource, issuesSource } from "../review/review-queue.ts"
import { useStore } from "../store.ts"
import { PageTabs } from "../ui/shell/page-frame.tsx"

const SOURCES: readonly { id: IssuesSource; label: string }[] = [
  { id: "issues", label: "reviewQueue.sourceIssues" },
  { id: "reviews", label: "reviewQueue.sourceReviews" },
]

export function SourceSwitch() {
  useLocale()
  const current = useStore(issuesSource)
  return (
    <PageTabs
      tabs={SOURCES.map((source) => ({ id: source.id, label: t(source.label as "reviewQueue.sourceIssues") }))}
      value={current}
      onChange={(id) => issuesSource.set(id)}
    />
  )
}
