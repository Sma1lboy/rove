import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ContextWedge, chatTool } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../../bridge.ts"
import { fileHome } from "../../browser/file-home.ts"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { errorMessage } from "../../mods/pages-kit.ts"
import { ChipPopover } from "../../new-session/new-session-menus.tsx"
import { openFile, showPanel } from "../../panels/panel-state.ts"
import { toast } from "../../ui.ts"
import * as s from "../../ui/chat/context.ts"
import { useContextMeter } from "./context-percent.ts"
import {
  type ContextCost,
  type ContextCostItem,
  type ContextMeter,
  ContextReading,
  contextSource,
  fixedTokens,
  percentText,
  tokensText,
} from "./context-view.tsx"

const TOP = 5

export function ContextRingChip({ model, task, tabId }: { model: AppModel; task: TaskRow; tabId: string }) {
  const { meter, probed, readDetails } = useContextMeter(model, task.id, tabId, task.tabStatus?.[tabId]?.kind)
  if (!meter || meter.percent === null) return null
  return (
    <ChipPopover
      field="context"
      chat
      sans
      className={`${chatTool()} aria-expanded:bg-accent aria-expanded:text-foreground`}
      title={t("chatbar.contextOpen", { percent: Math.round(meter.percent) })}
      label={
        <>
          <ContextWedge percent={meter.percent} />
          <span className="sr-only">{t("chatbar.contextOpen", { percent: Math.round(meter.percent) })}</span>
        </>
      }
    >
      {(close) => (
        <>
          <ContextReading
            meter={meter}
            brief={
              <Costs
                meter={meter}
                engine={task.engine?.name ?? ""}
                probed={probed}
                onShown={readDetails}
                onOpen={(item) => openCost(model, task, tabId, item, close)}
              />
            }
          />
          <Button
            variant="row"
            className={s.CTX_MORE}
            onClick={() => {
              close()
              showPanel(task.id, "quota")
            }}
          >
            {t("context.all")}
            <span className={`${s.CTX_COST_MARK} ml-auto`}>
              <Chevron right />
            </span>
          </Button>
        </>
      )}
    </ChipPopover>
  )
}

function openCost(model: AppModel, task: TaskRow, tabId: string, item: ContextCostItem, close: () => void): void {
  const path = item.path
  if (!path) return
  close()
  const home = fileHome(path, [task], task.id)
  if (home && path.endsWith(".md")) {
    openFile(task.id, home.rel)
    return
  }
  model.client
    .request<{ label: string }>("context.openFile", { taskId: task.id, tabId, path })
    .then(({ label }) => toast(t("context.opened", { name: leaf(path), app: label })))
    .catch((e) => {
      const stale = e instanceof BridgeRequestError && e.code === "STALE_READING"
      toast(stale ? t("context.stale") : errorMessage(e), "error")
    })
}

const leaf = (path: string): string => path.split(/[\\/]/).pop() || path

function Costs(props: {
  meter: ContextMeter
  engine: string
  probed: boolean
  onShown: () => void
  onOpen: (item: ContextCostItem) => void
}) {
  const { meter, engine } = props
  useEffect(props.onShown, [])
  const fixed = fixedTokens(meter)
  if (fixed === null)
    return <p className={s.CTX_NOTE}>{props.probed ? t("context.noParts", { engine }) : t("context.probing")}</p>
  const about = meter.estimated ? "~" : ""
  const costs = (meter.costs ?? []).slice(0, TOP)
  return (
    <>
      <div>
        <Total name={t("context.fixed")} tokens={fixed} meter={meter} about={about} />
        <Total name={t("context.part.messages")} tokens={meter.used - fixed} meter={meter} about={about} />
      </div>
      {costs.length > 0 && (
        <div>
          <p className={s.CTX_TOP}>{t("context.top")}</p>
          <ul className={s.CTX_ROWS}>
            {costs.map((cost) => (
              <Cost key={`${cost.kind}:${cost.name}`} cost={cost} meter={meter} about={about} onOpen={props.onOpen} />
            ))}
          </ul>
        </div>
      )}
      <p className={s.CTX_NOTE}>{contextSource(meter, engine)}</p>
      {meter.mcpMissing && <p className={s.CTX_NOTE}>{t("context.mcpMissing")}</p>}
    </>
  )
}

function Total(props: { name: string; tokens: number; meter: ContextMeter; about: string }) {
  return (
    <p className={s.CTX_TOTAL}>
      <span className="min-w-0 flex-1">{props.name}</span>
      <strong className="font-semibold">
        {props.about}
        {tokensText(Math.max(0, props.tokens))}
      </strong>
      {props.meter.window !== null && (
        <span className={s.CTX_PCT}>{percentText((props.tokens / props.meter.window) * 100)}</span>
      )}
      <span className={s.CTX_COST_MARK} />
    </p>
  )
}

function costName(cost: ContextCost): { name: string; note: string } {
  if (cost.kind === "skills" || cost.kind === "agents")
    return { name: t(`context.cost.${cost.kind}`, { count: cost.count ?? 0 }), note: "" }
  if (cost.kind === "mcp") return { name: cost.name, note: t("context.cost.mcp", { count: cost.count ?? 0 }) }
  const file = leaf(cost.name)
  return { name: file, note: cost.name.slice(0, -file.length - 1) }
}

function Cost(props: {
  cost: ContextCost
  meter: ContextMeter
  about: string
  onOpen: (item: ContextCostItem) => void
}) {
  const { cost, meter, about } = props
  const [open, setOpen] = useState(false)
  const { name, note } = costName(cost)
  const items = cost.items ?? []
  const more = (cost.count ?? items.length) - items.length
  const cells = (
    <>
      <span className={s.CTX_COST_NAME}>
        <span className={s.CTX_COST_LEAF}>{name}</span>
        {note && <span className={s.CTX_COST_NOTE}>{note}</span>}
      </span>
      <span className={s.CTX_VALUE}>
        {about}
        {tokensText(cost.tokens)}
      </span>
      {meter.window !== null && <span className={s.CTX_PCT}>{percentText((cost.tokens / meter.window) * 100)}</span>}
      <span className={s.CTX_COST_MARK} aria-hidden="true">
        {items.length > 0 ? <Chevron right={!open} /> : cost.path && <Icon name="external" size="xs" />}
      </span>
    </>
  )
  if (items.length > 0)
    return (
      <li>
        <Button variant="row" className={s.CTX_COST} aria-expanded={open} onClick={() => setOpen(!open)}>
          {cells}
        </Button>
        <Fold open={open}>
          <ul className={s.CTX_ROWS}>
            {items.map((item) => (
              <li key={item.path ?? item.name}>
                <Button
                  variant="row"
                  className={`${s.CTX_COST} pl-5`}
                  disabled={!item.path}
                  title={item.path}
                  onClick={() => props.onOpen(item)}
                >
                  <span className={`${s.CTX_COST_NAME} text-muted-foreground`}>
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className={s.CTX_VALUE}>
                    {about}
                    {tokensText(item.tokens)}
                  </span>
                  <span className={s.CTX_COST_MARK} aria-hidden="true">
                    {item.path && <Icon name="external" size="xs" />}
                  </span>
                </Button>
              </li>
            ))}
            {more > 0 && <li className={`${s.CTX_COST} ${s.CTX_COST_REST}`}>{t("context.more", { count: more })}</li>}
          </ul>
        </Fold>
      </li>
    )
  return (
    <li>
      <Button
        variant="row"
        className={s.CTX_COST}
        disabled={!cost.path}
        title={cost.path ?? cost.name}
        onClick={() => props.onOpen(cost)}
      >
        {cells}
      </Button>
    </li>
  )
}
