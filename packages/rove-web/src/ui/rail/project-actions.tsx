import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { t } from "../../i18n/index.ts"
import { openViewMenu } from "../../rail/rail-sort.ts"
import { openPage, openSessions } from "../../shell/layout.ts"
import { PROJECT_ADD, PROJECT_NAME, PROJECT_TOGGLE, PROJECT_TOOLS, projectChevron } from "./rail.ts"

export function GroupActions(props: {
  label: string
  bots?: boolean
  repo?: string | undefined
  view?: string | undefined
  collapsed: boolean
  onToggle: () => void
  onNewTask?: (() => void) | undefined
  onNewGroup?: (() => void) | undefined
}) {
  const { repo, label, collapsed } = props
  const bots = props.bots
  const open = repo ? () => openSessions(repo) : bots ? () => openPage("bots") : null
  const addLabel = t(bots ? "bots.add" : "rail.newTask")
  const foldLabel = t(collapsed ? "rail.expandGroup" : "rail.collapseGroup", { name: label })
  return (
    <>
      {open && (
        <button type="button" className={PROJECT_NAME} title={repo} onClick={open}>
          <span className="truncate">{label}</span>
        </button>
      )}
      <button
        type="button"
        className={`${PROJECT_TOGGLE} ${open ? "min-w-6 shrink-0 justify-center" : "-ml-1"}`}
        aria-label={open ? foldLabel : undefined}
        aria-expanded={!collapsed}
        title={foldLabel}
        onClick={props.onToggle}
      >
        {!open && <span className="truncate">{label}</span>}
        <Chevron right={collapsed} className={projectChevron(collapsed)} />
      </button>
      <span className={PROJECT_TOOLS}>
        <button
          type="button"
          className={PROJECT_ADD}
          title={t("rail.view.title")}
          aria-label={t("rail.view.title")}
          aria-haspopup="menu"
          onClick={(e) => openViewMenu(e, props.view)}
        >
          <Icon name="filter" size="xs" />
        </button>
        {props.onNewTask && (
          <button
            type="button"
            className={PROJECT_ADD}
            title={addLabel}
            aria-label={addLabel}
            onClick={props.onNewTask}
          >
            <Icon name="add" />
          </button>
        )}
        {props.onNewGroup && (
          <button
            type="button"
            className={PROJECT_ADD}
            title={t("bots.newGroup")}
            aria-label={t("bots.newGroup")}
            aria-haspopup="dialog"
            onClick={props.onNewGroup}
          >
            <Icon name="users-plus" />
          </button>
        )}
      </span>
    </>
  )
}
