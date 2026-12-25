import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { PhoneGroup, PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"
import { SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import {
  MCP_SHEET_MORE,
  MCP_SUB,
  MC_GROUP,
  MC_HEAD,
  MC_ITEM,
  MC_ITEM_META,
  MC_ITEM_TITLE,
  MC_NAME,
  machineSection,
} from "../ui/pages/machines.ts"
import { groupByState } from "./machines-overview.ts"

interface SessionListProps {
  tasks: readonly TaskRow[]
  phone?: boolean
  onOpen: (task: TaskRow) => void
}

export function sessionCounts(tasks: readonly TaskRow[]): string {
  return (
    groupByState(tasks)
      .map((group) => `${group.tasks.length} ${t(`rail.state.${group.state}`)}`)
      .join(" · ") || t("machines.noTasks")
  )
}

export function SessionList({ tasks, phone, onOpen }: SessionListProps) {
  return groupByState(tasks).map((group) => (
    <div key={group.state}>
      <p className={`${MC_GROUP} ${phone ? "mx-0 px-2" : "m-0"}`}>{t(`rail.state.${group.state}`)}</p>
      {group.tasks.map((task) =>
        phone ? (
          <SheetRow key={task.id} stacked onClick={() => onOpen(task)}>
            <span className="line-clamp-2 text-body wrap-anywhere">{task.label}</span>
            {task.branch && <span className="truncate text-meta text-muted-foreground">{task.branch}</span>}
          </SheetRow>
        ) : (
          <Button
            key={task.id}
            variant="row"
            className={`${MC_ITEM} w-full rounded-sm py-0.5 hover:bg-hover`}
            onClick={() => onOpen(task)}
          >
            <span className={MC_ITEM_TITLE}>{task.label}</span>
            <span className={MC_ITEM_META}>{task.branch}</span>
          </Button>
        ),
      )}
    </div>
  ))
}

export function LocalSessions(props: SessionListProps) {
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(false)
  const toggle = () => {
    setSeen(true)
    setOpen(!open)
  }
  const title = t("machines.localSessions")
  const counts = sessionCounts(props.tasks)
  const arrow = <Chevron right={!open} className="text-subtle-foreground" />
  const list = (
    <Fold open={open}>
      {seen && (
        <div className={props.phone ? MCP_SHEET_MORE : undefined}>
          <SessionList {...props} />
        </div>
      )}
    </Fold>
  )
  if (props.phone)
    return (
      <PhoneGroup inset>
        <PhoneStatusRow
          aria-expanded={open}
          mark={<Icon name="device-desktop" size="lg" className="text-muted-foreground" />}
          title={title}
          line2={<span className={MCP_SUB}>{counts}</span>}
          status={arrow}
          onClick={toggle}
        />
        {list}
      </PhoneGroup>
    )
  return (
    <section className={machineSection(true)}>
      <Button variant="row" className={`${MC_HEAD} w-full py-1`} aria-expanded={open} onClick={toggle}>
        <span className={MC_NAME}>{title}</span>
        <span className="text-muted-foreground">{counts}</span>
        {arrow}
      </Button>
      {list}
    </section>
  )
}
