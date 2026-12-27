import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { DialogClose } from "@sma1lboy/rove-ui/dialog.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { PhoneActions } from "@sma1lboy/rove-ui/phone.tsx"
import { SHEET_LIST, SHEET_SEP, Sheet, SheetRow } from "@sma1lboy/rove-ui/sheet.tsx"
import { type ReactNode, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import {
  MCP_SHEET_HEAD,
  MCP_SHEET_MAIN,
  MCP_SHEET_MORE,
  MCP_SHEET_NAME,
  MCP_SHEET_SUB,
  MC_GROUP,
  MC_ITEM_META,
} from "../ui/pages/machines.ts"
import { RepoList } from "./machine-repos.tsx"
import { groupByState } from "./machines-overview.ts"
import type { MachineRow } from "./machines-view.tsx"

export interface MachineDoes {
  readonly start: () => void
  readonly open: (task: TaskRow) => void
  readonly check?: () => void
  readonly checkLabel: string
  readonly update?: () => void
  readonly rename?: () => void
  readonly remove?: () => void
  readonly closeSandbox?: () => void
}

function More(props: { label: string; count?: number; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(false)
  return (
    <>
      <SheetRow
        aria-expanded={open}
        onClick={() => {
          setSeen(true)
          setOpen(!open)
        }}
      >
        <span className="min-w-0 flex-1">{props.label}</span>
        {props.count !== undefined && <span className="text-muted-foreground">{props.count}</span>}
        <Chevron right={!open} className="text-subtle-foreground" />
      </SheetRow>
      <Fold open={open} className="flex-none">
        {seen && <div className={MCP_SHEET_MORE}>{props.children}</div>}
      </Fold>
    </>
  )
}

export function MachineSheet(props: {
  model: AppModel
  row: MachineRow
  name: string
  sub: string
  tasks: readonly TaskRow[]
  does: MachineDoes
  onClose: () => void
}) {
  const { does, name, row, tasks } = props
  const online = row.state === "online"
  const next = useRef<(() => void) | null>(null)
  const restoreFocus = useRef(true)
  return (
    <Sheet
      label={name}
      restoreFocus={restoreFocus}
      header={(close) => (
        <div className={MCP_SHEET_HEAD}>
          <div className="min-w-0">
            <h2 className={MCP_SHEET_NAME}>{name}</h2>
            <p className={MCP_SHEET_SUB}>{props.sub}</p>
          </div>
          <DialogClose label={t("dialog.close")} onClick={close} />
        </div>
      )}
      onClose={() => {
        props.onClose()
        next.current?.()
      }}
    >
      {(close) => {
        const pick = (run: () => void) => () => {
          next.current ??= run
          restoreFocus.current = next.current !== does.rename
          close()
        }
        const main = online
          ? { label: t("machines.newHere"), run: does.start }
          : does.check && { label: t(does.checkLabel), run: does.check }
        return (
          <div className={SHEET_LIST} data-machine-sheet={row.alias}>
            {main && (
              <div className={MCP_SHEET_MAIN}>
                <PhoneActions actions={[{ label: main.label, tone: "accent", onClick: pick(main.run) }]} />
              </div>
            )}
            {tasks.length > 0 && (
              <More label={t("machines.tasks")} count={tasks.length}>
                {groupByState(tasks).map((group) => (
                  <div key={group.state}>
                    <p className={`${MC_GROUP} mx-0 px-2`}>{t(`rail.state.${group.state}`)}</p>
                    {group.tasks.map((task) => (
                      <SheetRow key={task.id} onClick={pick(() => does.open(task))}>
                        <span className="min-w-0 flex-1 truncate">{task.label}</span>
                        <span className={`${MC_ITEM_META} text-meta`}>{task.branch}</span>
                      </SheetRow>
                    ))}
                  </div>
                ))}
              </More>
            )}
            {online && (
              <More label={t("machines.repos")}>
                <div className="pr-2">
                  <RepoList model={props.model} alias={row.alias} />
                </div>
              </More>
            )}
            {does.update && <SheetRow onClick={pick(does.update)}>{t("machines.update", { machine: name })}</SheetRow>}
            {does.rename && <SheetRow onClick={pick(does.rename)}>{t("machines.rename")}</SheetRow>}
            {(does.remove || does.closeSandbox) && <hr className={SHEET_SEP} />}
            {does.remove && (
              <SheetRow tone="danger" onClick={pick(does.remove)}>
                {t("machines.remove")}
              </SheetRow>
            )}
            {does.closeSandbox && (
              <SheetRow tone="danger" onClick={pick(does.closeSandbox)}>
                {t("machines.closeSandbox")}
              </SheetRow>
            )}
          </div>
        )
      }}
    </Sheet>
  )
}
