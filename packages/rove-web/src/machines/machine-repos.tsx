import { repoIdLabel } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import type { RemoteRepo } from "../new-session/new-session-remote.ts"
import { Pending } from "../ui/controls/stale.tsx"
import { MC_ITEM, MC_ITEM_META, MC_ITEM_TITLE, MC_NOTE } from "../ui/pages/machines.ts"

interface ReposReply {
  readonly repos: readonly RemoteRepo[]
  readonly reason?: string
  readonly message?: string
}

const listedRepo = ({ id, primary, checkouts }: RemoteRepo) => ({ id, path: primary ?? checkouts[0] ?? "" })

export function RepoList({ model, alias }: { model: AppModel; alias: string }) {
  const read = useRemembered<ReposReply>(model, "machines.repos", { machine: alias })
  const reply = read.value
  if (read.failed) return <p className={MC_NOTE}>{t("machines.reposFailed", { message: read.error ?? "" })}</p>
  if (!reply) return <Pending rows={2} row="h-5" className="pl-2" />
  if (reply.reason) {
    return <p className={MC_NOTE}>{t("machines.reposFailed", { message: reply.message ?? reply.reason })}</p>
  }
  if (reply.repos.length === 0) return <p className={MC_NOTE}>{t("machines.noRepos")}</p>
  const listed = reply.repos.map(listedRepo)
  return (
    <Stale stale={read.stale} className="flex flex-col gap-1">
      {reply.repos.map((repo) => (
        <div key={repo.id} className={MC_ITEM}>
          <span className={MC_ITEM_TITLE}>{repoIdLabel(listedRepo(repo), listed)}</span>
          <span className={MC_ITEM_META} title={repo.primary ?? repo.checkouts[0]}>
            {repo.primary ?? repo.checkouts[0] ?? ""}
          </span>
        </div>
      ))}
    </Stale>
  )
}
