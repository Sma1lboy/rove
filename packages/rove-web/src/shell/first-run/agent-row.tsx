import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useRef } from "react"
import { t } from "../../i18n/index.ts"
import type { AppModel } from "../../model.ts"
import { useEngineIcons } from "../../sessions/engine-icons.ts"
import { menuUnder } from "../../ui.ts"
import { EngineIcon } from "../../ui/brand/engine-icon.tsx"
import { ChipRow } from "../../ui/controls/chip-row.tsx"
import {
  FR_AGENT,
  FR_AGENT_HAVE,
  FR_AGENT_ICON,
  FR_AGENT_NAME,
  FR_MORE_DOT,
  FR_MORE_DOTS,
  FR_ROW,
} from "../../ui/pages/first-run.ts"
import { addCustomAgent } from "./custom-agent.tsx"
import { fall } from "./fall.ts"
import type { Have } from "./stages.ts"

export interface AgentCell {
  readonly id: string
  readonly name: string
}

const FIRST = ["claude", "codex", "copilot", "kimi", "pi"]
const RANK = { ready: 0, out: 1, none: 2 } as const

export function AgentRow(props: {
  readonly model: AppModel
  readonly agents: readonly AgentCell[]
  readonly value: string
  readonly have: (id: string) => Have
  readonly onPick: (id: string) => void
  readonly onAdded: (id: string) => void
}) {
  const icons = useEngineIcons(props.model)
  const on = useRef<HTMLButtonElement>(null)
  const byId = new Map(props.agents.map((a) => [a.id, a]))
  const head = FIRST.flatMap((id) => byId.get(id) ?? [])
  const picked = byId.get(props.value)
  const row = !picked || head.includes(picked) ? head : [...head.slice(0, FIRST.length - 1), picked]
  const shown = row
    .map((a, i) => ({ a, i }))
    .sort((x, y) => RANK[props.have(x.a.id)] - RANK[props.have(y.a.id)] || x.i - y.i)
    .map(({ a }) => a)
  const rest = props.agents.filter((a) => !shown.includes(a))
  const was = useRef(props.value)

  useEffect(() => {
    if (was.current === props.value) return
    was.current = props.value
    if (on.current) void fall(on.current)
  }, [props.value])

  const landing = useRef(false)
  useEffect(() => {
    if (!landing.current || on.current?.dataset.chip !== props.value) return
    landing.current = false
    on.current.focus()
  })

  return (
    <div className={FR_ROW} data-field="agent-row">
      <ChipRow
        label={t("firstRun.rowLabel")}
        look={{ row: "contents", chip: FR_AGENT }}
        chosenRef={on}
        value={props.value}
        onChange={props.onPick}
        choices={shown.map((a) => {
          const have = props.have(a.id)
          return {
            id: a.id,
            label: a.name,
            body: (
              <>
                <span className="relative">
                  <span className={FR_AGENT_ICON}>
                    <EngineIcon icon={icons.get(a.id)} seed={a.name} large />
                  </span>
                  {have !== "none" && <i className={FR_AGENT_HAVE[have]} data-have={have} />}
                </span>
                <span className={FR_AGENT_NAME}>{a.name}</span>
                {have !== "none" && (
                  <span className="sr-only">{t(have === "ready" ? "firstRun.haveReady" : "firstRun.haveOut")}</span>
                )}
              </>
            ),
          }
        })}
      />
      <Button
        variant="row"
        className={FR_AGENT}
        data-field="agent-more"
        onClick={(e) =>
          menuUnder(e.currentTarget, [
            ...rest.map((a) => ({
              label: a.name,
              icon: <EngineIcon icon={icons.get(a.id)} seed={a.name} />,
              run: () => props.onPick(a.id),
            })),
            {
              label: t("firstRun.custom"),
              icon: <EngineIcon icon={undefined} blank />,
              section: "custom",
              run: () =>
                addCustomAgent(props.model, (id) => {
                  landing.current = true
                  props.onAdded(id)
                }),
            },
          ])
        }
      >
        <span className={FR_MORE_DOTS} aria-hidden="true">
          <i className={FR_MORE_DOT} />
          <i className={FR_MORE_DOT} />
          <i className={FR_MORE_DOT} />
        </span>
        <span className={FR_AGENT_NAME}>{t("firstRun.more")}</span>
      </Button>
    </div>
  )
}
