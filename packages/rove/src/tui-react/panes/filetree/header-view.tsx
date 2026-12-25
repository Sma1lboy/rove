/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import type { GitScope } from "@sma1lboy/rove-core/worktree/git-status.ts"
import type { PausedGitOperation } from "../../../tui/ops/conflict-prompt"
import { type FileTreeTab, TAB_ORDER, tabLabelKey } from "../../../tui/panes/filetree/keys-core"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useHoverFill } from "../../ui/use-hover-fill"
import { SidebarSearchInput } from "../sidebar/chrome"
import type { FileSearch } from "./use-file-search"

export type FileTreeHeaderProps = {
  tab: FileTreeTab
  scope: GitScope
  base: string | null
  search?: Pick<FileSearch, "query" | "textPending">
  resultCount: number
  onSelectTab: (tab: FileTreeTab) => void
  onDiffAll?: () => void
  dotHidden?: boolean
  pausedOperation?: PausedGitOperation | null
  changesTree: boolean
  onToggleChangesView: () => void
}

function HeaderChip(props: { label: string; onPress: () => void }) {
  const { theme } = useTheme()
  return (
    <text
      fg={theme.accent}
      wrapMode="none"
      onMouseUp={(e: { stopPropagation(): void }) => {
        e.stopPropagation()
        props.onPress()
      }}
    >
      {props.label}
    </text>
  )
}

function HeaderTab(props: { label: string; active: boolean; onSelect: () => void }) {
  const { theme } = useTheme()
  const hover = useHoverFill()
  return (
    <box backgroundColor={props.active ? undefined : hover.fill} {...hover.handlers} onMouseUp={props.onSelect}>
      <text
        fg={props.active ? theme.primary : hover.hovered ? theme.text : theme.textMuted}
        attributes={props.active ? TextAttributes.BOLD : undefined}
        wrapMode="none"
      >
        {props.label}
      </text>
    </box>
  )
}

export function FileTreeHeaderView(props: FileTreeHeaderProps) {
  const { theme } = useTheme()
  const t = useT()
  return (
    <>
      <box flexDirection="row" paddingBottom={0} flexShrink={0} gap={2}>
        {TAB_ORDER.map((tabId) => (
          <HeaderTab
            key={tabId}
            label={t(tabLabelKey(tabId))}
            active={props.tab === tabId}
            onSelect={() => props.onSelectTab(tabId)}
          />
        ))}
      </box>
      {props.pausedOperation ? (
        <text fg={theme.warning} wrapMode="word">
          {t(`files.paused.${props.pausedOperation}`)}
        </text>
      ) : null}
      {props.search ? (
        <box flexDirection="column" paddingTop={1} flexShrink={0}>
          <SidebarSearchInput
            query={props.search.query}
            matchCount={props.resultCount}
            totalCount={props.resultCount}
            placeholder={t("files.search.placeholder")}
            status={props.search.textPending ? t("files.search.searchingText") : String(props.resultCount)}
          />
        </box>
      ) : props.tab === "changes" ? (
        <box flexDirection="column" paddingBottom={1} flexShrink={0} gap={0}>
          <text fg={theme.textMuted} wrapMode="word">
            {props.scope === "branch" && props.base != null
              ? t("files.scope.branch", { base: props.base })
              : t("files.scope.working")}
            {props.base != null ? `  ${t("files.scope.toggleHint")}` : `  ${t("files.scope.noBase")}`}
          </text>
          <box flexDirection="row" flexWrap="wrap" columnGap={2}>
            {t("files.legend.changes")
              .split(" · ")
              .map((entry) => (
                <text key={entry} fg={theme.textMuted} wrapMode="none" flexShrink={0}>
                  {entry}
                </text>
              ))}
          </box>
          <box flexDirection="row" flexWrap="wrap" columnGap={2}>
            {props.onDiffAll ? <HeaderChip label={t("files.actions.diffAll")} onPress={props.onDiffAll} /> : null}
            <HeaderChip
              label={t(props.changesTree ? "files.actions.listView" : "files.actions.treeView")}
              onPress={props.onToggleChangesView}
            />
          </box>
        </box>
      ) : (
        <box flexDirection="row" paddingBottom={1} flexShrink={0}>
          {props.dotHidden ? (
            <text fg={theme.textMuted} wrapMode="none">
              {t("files.dotHidden")}
            </text>
          ) : null}
        </box>
      )}
    </>
  )
}
