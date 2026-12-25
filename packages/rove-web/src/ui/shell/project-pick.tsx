import { projectLabel } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import { Select } from "@sma1lboy/rove-ui/select.tsx"
import { t, useLocale } from "../../i18n/index.ts"

export function ProjectPick(props: { repos: readonly string[]; value: string; onPick: (repo: string) => void }) {
  useLocale()
  const { repos, value } = props
  if (repos.length < 2)
    return (
      <span className="max-w-60 truncate font-sans text-meta text-muted-foreground" title={value} data-project-pick>
        {projectLabel(value, repos)}
      </span>
    )
  return (
    <span className="max-w-60 min-w-0 narrow:max-w-full narrow:self-start" title={value} data-project-pick>
      <Select
        label={t("pages.routineProject")}
        value={value}
        picks={repos.map((repo) => ({ value: repo, label: projectLabel(repo, repos) }))}
        onPick={props.onPick}
      />
    </span>
  )
}
