import { useEffect, useState } from "react"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { FolderBrowser } from "./new-session-folder-browser.tsx"
import { SearchList } from "./new-session-menus.tsx"
import { githubRepoHeld } from "./new-session-remote.ts"
import {
  cloneSource,
  expandTilde,
  githubRepoName,
  isAbsolutePath,
  isPathInput,
  splitRepoRow,
  stripTrailingSlash,
} from "./new-task-paths.ts"
import { NO_PROJECT_KEY } from "./rail.ts"
import { lastReply, requestRemembered } from "./remembered.ts"

interface GithubRepos {
  readonly repos: ReadonlyArray<{ nameWithOwner: string; description: string; isPrivate: boolean }>
  readonly reason?: string
}

export const CLONE_PREFIX = "clone:"

const OPEN_FOLDER = "\0open-folder"

export function RepoMenu(props: {
  model: AppModel
  saved: readonly string[]
  picked: readonly string[]
  primary: string
  home: string
  query: string
  onQuery: (value: string) => void
  onToggle: (path: string, add: boolean) => void
  onClone: (source: string) => void
  cloning?: string
  close: () => void
  remote?: { readonly name: string; readonly empty: string; readonly blocked: boolean }
  ungrouped?: { readonly on: boolean; readonly pick: () => void }
}) {
  const { model, saved, picked, primary, home, query, remote } = props
  const [browsing, setBrowsing] = useState(false)
  const [github, setGithub] = useState<GithubRepos | null>(() => lastReply<GithubRepos>(model, "github.repos") ?? null)
  useEffect(() => {
    let stale = false
    const off = model.client.onOpen(() => {
      requestRemembered<GithubRepos>(model, "github.repos")
        .then((res) => !stale && setGithub(res))
        .catch(() => !stale && setGithub((now) => now ?? { repos: [], reason: "failed" }))
    })
    return () => {
      stale = true
      off()
    }
  }, [model])

  const typed = query.trim()
  const needle = typed.toLowerCase()
  const named = githubRepoName(typed)
  const local = saved.filter(
    (path) =>
      path.toLowerCase().includes(needle) ||
      (named !== null && `/${splitRepoRow(path).base.toLowerCase()}` === named.slice(named.indexOf("/"))),
  )
  const noFolder = t("newSession.noFolder")
  const ungrouped =
    props.ungrouped && (!typed || noFolder.toLowerCase().includes(typed.toLowerCase()))
      ? [{ key: NO_PROJECT_KEY, text: noFolder, checked: props.ungrouped.on }]
      : []
  const names = saved.map((path) => splitRepoRow(path).base.toLowerCase())
  const shared = (base: string) => names.filter((name) => name === base.toLowerCase()).length > 1
  const projects = local.map((path, i) => {
    const { base, dir } = splitRepoRow(path)
    const where = shared(base) ? dir : ""
    const lead = path === primary && picked.length > 1 ? t("newSession.primary") : ""
    return {
      key: path,
      text: base,
      dim: [lead, where].filter(Boolean).join(", ") || undefined,
      dimPath: true,
      title: path,
      checked: picked.includes(path),
      ruled: i === 0 && ungrouped.length > 0,
    }
  })
  const source = cloneSource(typed)
  const clone = source && (source.includes(":") || local.length === 0) ? source : null
  const typedPath =
    !clone && isPathInput(typed) && !saved.includes(typed) && (!remote || isAbsolutePath(typed))
      ? stripTrailingSlash(expandTilde(typed, home))
      : ""
  const more = (github?.repos ?? [])
    .filter((repo) => repo.nameWithOwner.toLowerCase().includes(named ?? needle))
    .filter((repo) => !githubRepoHeld(saved, repo.nameWithOwner, remote !== undefined))
    .sort((a, b) => Number(b.nameWithOwner.toLowerCase() === named) - Number(a.nameWithOwner.toLowerCase() === named))
    .map((repo) => ({
      key: CLONE_PREFIX + repo.nameWithOwner,
      text: repo.nameWithOwner,
      dim: repo.description,
      title: repo.description,
      checked: props.cloning === repo.nameWithOwner,
    }))
  const listed = named !== null && !/^(?:ssh:|git@)/i.test(typed) && more[0]?.text.toLowerCase() === named
  const extra = listed
    ? null
    : clone
      ? {
          key: CLONE_PREFIX + clone,
          text: remote
            ? t("newSession.cloneRowOn", { source: clone, machine: remote.name })
            : t("newSession.cloneRow", { source: clone }),
        }
      : typedPath
        ? { key: typedPath, text: typedPath, checked: picked.includes(typedPath) }
        : null

  const openFolder = remote ? null : { key: OPEN_FOLDER, text: t("newSession.openFolder") }
  if (browsing)
    return (
      <FolderBrowser
        model={model}
        start={(primary && splitRepoRow(primary).dir) || (home ? `${stripTrailingSlash(home)}/` : "~/")}
        onUse={(path) => props.onToggle(path, false)}
        onBack={() => setBrowsing(false)}
      />
    )

  return (
    <SearchList
      placeholder={t(remote ? "newSession.repoSearchRemote" : "newSession.repoSearch")}
      empty={remote?.empty ?? t(github ? "newSession.repoEmpty" : "newSession.githubLoading")}
      rows={remote?.blocked ? [] : [...ungrouped, ...projects]}
      pinned={openFolder}
      query={query}
      onQuery={props.onQuery}
      extra={remote?.blocked ? null : extra}
      more={remote?.blocked ? [] : more}
      moreLabel={t("newSession.githubGroup")}
      onPick={(key, add) => {
        if (key === OPEN_FOLDER) return setBrowsing(true)
        if (key === NO_PROJECT_KEY) {
          props.ungrouped?.pick()
          return props.close()
        }
        if (!key.startsWith(CLONE_PREFIX)) return props.onToggle(key, add)
        props.onClone(key.slice(CLONE_PREFIX.length))
        props.close()
      }}
    />
  )
}
