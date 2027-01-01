import { repoMatchRank, repoMatches } from "@sma1lboy/rove-core/lib/pure/repo-match.ts"
import { useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import { useHeldEnter } from "../keys/held-enter.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { NO_PROJECT_KEY } from "../rail/rail.ts"
import { composing } from "../terminal/composer/ime.ts"
import * as C from "../ui/chat/composer.ts"
import { FolderBrowser } from "./new-session-folder-browser.tsx"
import { FolderIcon } from "./new-session-icons.tsx"
import { ChipPopover, SearchList } from "./new-session-menus.tsx"
import { type RemotePick, cloneLabel, githubRepoHeld } from "./new-session-remote.ts"
import { useTypedFolders } from "./new-session-typed-path.ts"
import { repoChipLabel } from "./new-session.ts"
import {
  cloneSource,
  expandTilde,
  githubRepoName,
  isAbsolutePath,
  isPathInput,
  splitRepoRow,
  stripTrailingSlash,
  tildify,
} from "./new-task-paths.ts"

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
  onClone: (source: string, add: boolean) => void
  cloning?: readonly string[]
  close: () => void
  remote?: { readonly name: string; readonly empty: string; readonly blocked: boolean }
  ungrouped?: { readonly on: boolean; readonly pick: (close: () => void) => void }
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
  const known = remote ? saved : [...saved, ...picked.filter((path) => !saved.includes(path))]
  const local = known
    .filter(
      (path) =>
        repoMatches(path, needle) ||
        (named !== null && `/${splitRepoRow(path).base.toLowerCase()}` === named.slice(named.indexOf("/"))),
    )
    .sort((a, b) => repoMatchRank(a, needle) - repoMatchRank(b, needle))
  const noFolder = t("newSession.noFolder")
  const ungrouped =
    props.ungrouped && (!typed || noFolder.toLowerCase().includes(typed.toLowerCase()))
      ? [{ key: NO_PROJECT_KEY, text: noFolder, checked: props.ungrouped.on }]
      : []
  const names = known.map((path) => splitRepoRow(path).base.toLowerCase())
  const shared = (base: string) => names.filter((name) => name === base.toLowerCase()).length > 1
  const pickedCount = picked.length + (props.cloning?.length ?? 0)
  const projects = local.map((path, i) => {
    const { base, dir } = splitRepoRow(path)
    const where = shared(base) ? dir : ""
    const lead = path === primary && pickedCount > 1 ? t("newSession.primary") : ""
    return {
      key: path,
      text: base,
      dim: [lead, where].filter(Boolean).join(", ") || undefined,
      dimPath: true,
      title: where ? path : base,
      checked: picked.includes(path),
      ruled: i === 0 && ungrouped.length > 0,
    }
  })
  const source = cloneSource(typed)
  const clone = source && (source.includes(":") || local.length === 0) ? source : null
  const typedPath =
    !clone && isPathInput(typed) && !known.includes(typed) && (!remote || isAbsolutePath(typed))
      ? stripTrailingSlash(expandTilde(typed, home))
      : ""
  const more = (github?.repos ?? [])
    .filter((repo) => repo.nameWithOwner.toLowerCase().includes(named ?? needle))
    .filter((repo) => !githubRepoHeld(known, repo.nameWithOwner, remote !== undefined))
    .sort((a, b) => Number(b.nameWithOwner.toLowerCase() === named) - Number(a.nameWithOwner.toLowerCase() === named))
    .map((repo) => ({
      key: CLONE_PREFIX + repo.nameWithOwner,
      text: repo.nameWithOwner,
      dim: repo.description,
      title: repo.description,
      checked: props.cloning?.includes(repo.nameWithOwner),
    }))
  const listed = named !== null && !/^(?:ssh:|git@)/i.test(typed) && more[0]?.text.toLowerCase() === named
  const cloneRow = clone
    ? {
        key: CLONE_PREFIX + clone,
        text: remote
          ? t("newSession.cloneRowOn", { source: clone, machine: remote.name })
          : t("newSession.cloneRow", { source: clone }),
        checked: props.cloning?.includes(clone),
        ruled: true,
      }
    : null
  const under = cloneRow !== null && !listed && more.length > 0 && !clone?.includes(":")
  const extra =
    listed || under
      ? null
      : (cloneRow ??
        (remote && typedPath ? { key: typedPath, text: typedPath, checked: picked.includes(typedPath) } : null))
  const typedLocal = !remote && typedPath !== "" && (typed.startsWith("~") || isAbsolutePath(typedPath))
  const found = useTypedFolders(model, typedLocal ? typed : "")
  const folders = found.folders
    .filter((path) => !local.includes(path))
    .map((path) => {
      const { base, dir } = splitRepoRow(path)
      const where = typed.startsWith("~") ? tildify(dir, home) : dir
      return { key: path, text: base, dim: where, dimPath: true, title: base, checked: picked.includes(path) }
    })

  const waiting = typedLocal
    ? !found.settled
    : github === null && typed !== "" && !remote?.blocked && !extra && ungrouped.length + projects.length === 0
  const enter = useHeldEnter<boolean>(query, waiting, (add) => {
    const first = typedLocal ? (projects[0] ?? folders[0]) : undefined
    if (first) props.onToggle(first.key, add)
    else if (!typedLocal && more[0]) props.onClone(more[0].text, add)
  })
  const openFolder = remote ? null : { key: OPEN_FOLDER, text: t("newSession.openFolder") }
  if (browsing)
    return (
      <FolderBrowser
        model={model}
        start={(primary && splitRepoRow(primary).dir) || (home ? `${stripTrailingSlash(home)}/` : "~/")}
        picked={picked}
        onUse={props.onToggle}
        onBack={() => setBrowsing(false)}
      />
    )

  return (
    <div
      className="contents"
      onKeyDownCapture={(e) => {
        if (e.key !== "Enter" || !waiting || composing(e)) return
        e.preventDefault()
        e.stopPropagation()
        enter(e.shiftKey || e.metaKey || e.ctrlKey)
      }}
    >
      <SearchList
        placeholder={t(remote ? "newSession.repoSearchRemote" : "newSession.repoSearch")}
        empty={
          remote?.empty ??
          (typedLocal
            ? found.settled
              ? t("newSession.folderMissing")
              : ""
            : t(github ? "newSession.repoEmpty" : "newSession.githubLoading"))
        }
        rows={remote?.blocked ? [] : [...ungrouped, ...projects, ...folders]}
        pinned={typedLocal && !found.settled && projects.length + folders.length === 0 ? null : openFolder}
        query={query}
        onQuery={props.onQuery}
        extra={remote?.blocked ? null : extra}
        more={remote?.blocked ? [] : under && cloneRow ? [...more, cloneRow] : more}
        moreLabel={t("newSession.githubGroup")}
        onPick={(key, add) => {
          if (key === OPEN_FOLDER) {
            const native = window.roveDesktop?.folders
            if (!native) return setBrowsing(true)
            const start = (primary && splitRepoRow(primary).dir) || home || undefined
            return void native.pick(start).then((path) => path && props.onToggle(path, add))
          }
          if (key === NO_PROJECT_KEY) return props.ungrouped?.pick(props.close)
          if (!key.startsWith(CLONE_PREFIX)) return props.onToggle(key, add)
          props.onClone(key.slice(CLONE_PREFIX.length), add)
        }}
      />
    </div>
  )
}

export function RepoChip(props: {
  model: AppModel
  remote: boolean
  pickedCount: number
  remotePick: RemotePick | null
  repos: readonly string[]
  toClones: readonly string[]
  saved: readonly string[]
  primary: string
  home: string
  query: string
  onQuery: (value: string) => void
  onToggle: (path: string, add: boolean, close: () => void) => void
  onClone: (source: string, add: boolean, close: () => void) => void
  remoteInfo?: { readonly name: string; readonly empty: string; readonly blocked: boolean }
  ungrouped?: { readonly on: boolean; readonly pick: (close: () => void) => void }
}) {
  const { model, remote, pickedCount, remotePick, repos, toClones } = props
  return (
    <ChipPopover
      field="repo"
      yields="keep"
      noTip
      title={!remote && pickedCount > 1 ? t("newSession.repoCount", { count: pickedCount }) : t("newSession.repo")}
      label={
        <>
          <FolderIcon />
          <span className={C.CHIP_TEXT}>
            {(remote
              ? remotePick?.clone
                ? cloneLabel(remotePick.ref)
                : repoChipLabel(remotePick ? [remotePick.ref] : [], [], props.saved)
              : repoChipLabel(repos, toClones, props.saved)) || t("newSession.chooseFolder")}
          </span>
        </>
      }
    >
      {(close) => (
        <RepoMenu
          model={model}
          saved={props.saved}
          picked={remote ? (remotePick ? [remotePick.ref] : []) : repos}
          primary={remote ? "" : props.primary}
          home={remote ? "" : props.home}
          query={props.query}
          onQuery={props.onQuery}
          onToggle={(path, add) => props.onToggle(path, add, close)}
          onClone={(source, add) => props.onClone(source, add, close)}
          cloning={remote ? undefined : toClones}
          close={close}
          remote={props.remoteInfo}
          ungrouped={props.ungrouped}
        />
      )}
    </ChipPopover>
  )
}
