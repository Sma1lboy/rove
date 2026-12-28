import { filterBranches } from "@sma1lboy/rove-core/lib/pure/branch-match.ts"
import { useState } from "react"
import { t } from "../i18n/index.ts"
import { ComposerToggle } from "../ui/chat/composer-toggle.tsx"
import { CHIP_WORD } from "../ui/chat/composer.ts"
import { WorktreeIcon, branchLabel } from "./new-session-icons.tsx"
import { RemoteBranchChip } from "./new-session-machine.tsx"
import { BranchesMenu, ChipPopover, SearchList } from "./new-session-menus.tsx"
import type { ProbeResult } from "./new-session-probes.ts"
import type { RemotePick } from "./new-session-remote.ts"
import { splitRepoRow } from "./new-task-paths.ts"

export function BranchChips(props: {
  remotePick: RemotePick | null
  remoteBase: string
  onRemoteBase: (ref: string) => void
  remote: boolean
  remoteWorktree: "on" | "off" | "required" | "plain"
  ungrouped: boolean
  inPlace: boolean
  plain: boolean
  multi?: boolean
  onToggleWorktree: () => void
  repos: readonly string[]
  probes: Readonly<Record<string, ProbeResult>>
  bases: Readonly<Record<string, string>>
  onBase: (path: string, ref: string) => void
  branchName: string
  onBranchName: (name: string) => void
}) {
  const [query, setQuery] = useState("")
  if (props.ungrouped) return null
  if (props.remote) {
    if (!props.remotePick) return null
    const state = props.remoteWorktree
    return (
      <>
        <WorktreeToggle
          on={state === "on" || state === "required"}
          disabled={state === "required" || state === "plain"}
          title={t(
            state === "plain"
              ? "newSession.worktreeNoGit"
              : state === "required"
                ? "newSession.worktreeRemoteRequired"
                : state === "off"
                  ? "newSession.worktreeOff"
                  : "newSession.worktreeOn",
          )}
          onClick={props.onToggleWorktree}
        />
        {(state === "on" || state === "required") && (
          <RemoteBranchChip value={props.remoteBase} onPick={props.onRemoteBase} />
        )}
      </>
    )
  }
  const { repos, bases, inPlace } = props
  const multi = props.multi ?? repos.length > 1
  const primary = repos[0] ?? ""
  const probe = props.probes[primary] ?? null
  const label = bases[primary] || probe?.current || ""
  const rows = filterBranches(probe?.branches ?? [], query).map((name) => ({
    key: name,
    text: name,
    checked: name === (bases[primary] || probe?.current),
  }))
  const branchRepos = repos.map((path) => ({
    path,
    name: splitRepoRow(path).base,
    primary: path === primary,
    branches: props.probes[path]?.branches ?? [],
    current: props.probes[path]?.current ?? "",
    base: bases[path] ?? "",
  }))
  return (
    <>
      <WorktreeToggle
        on={!inPlace}
        disabled={multi || props.plain}
        title={
          props.plain
            ? t("newSession.worktreeNoGit")
            : multi
              ? t("newSession.worktreeMulti")
              : t(inPlace ? "newSession.worktreeOff" : "newSession.worktreeOn")
        }
        onClick={props.onToggleWorktree}
      />
      {repos.length > 1 ? (
        <ChipPopover
          field="branch"
          yields="high"
          title={t("newSession.branches")}
          label={branchLabel(t("newSession.branches"))}
        >
          {() => (
            <BranchesMenu
              repos={branchRepos}
              branch={props.branchName}
              onBranch={props.onBranchName}
              onBase={props.onBase}
            />
          )}
        </ChipPopover>
      ) : (
        !inPlace &&
        probe?.ok &&
        label && (
          <ChipPopover field="branch" yields="high" title={t("newSession.branch")} label={branchLabel(label)}>
            {(close) => (
              <SearchList
                placeholder={t("newSession.branchSearch")}
                empty={t("newSession.branchEmpty")}
                rows={rows}
                query={query}
                onQuery={setQuery}
                onPick={(name) => {
                  props.onBase(primary, name)
                  setQuery("")
                  close()
                }}
              />
            )}
          </ChipPopover>
        )
      )}
    </>
  )
}

function WorktreeToggle(props: { on: boolean; disabled: boolean; title: string; onClick: () => void }) {
  return (
    <ComposerToggle on={props.on} disabled={props.disabled} title={props.title} onClick={props.onClick}>
      <WorktreeIcon />
      <span className={CHIP_WORD}>{t("newSession.worktree")}</span>
    </ComposerToggle>
  )
}
