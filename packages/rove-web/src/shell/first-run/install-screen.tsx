import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { cutTip } from "@sma1lboy/rove-ui/tooltip.ts"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { type Forming, FormingPlate } from "../../celestial/forming.tsx"
import { useEngineInstall, useForgetInstalled } from "../../engine-pick/engine-install.tsx"
import { t, useLocale } from "../../i18n/index.ts"
import { isTouch } from "../../keys/key-hints.ts"
import { lastReply, requestRemembered } from "../../lib/remembered.ts"
import type { AppModel } from "../../model.ts"
import { useEngineIcons } from "../../sessions/engine-icons.ts"
import { createStore, useStore } from "../../store.ts"
import { dialog, openNewSessionFrom } from "../../ui.ts"
import { EngineIcon } from "../../ui/brand/engine-icon.tsx"
import {
  FIRST_RUN,
  FIRST_RUN_COLUMN,
  FR_BLOCK,
  FR_FOOT,
  FR_LOG,
  FR_LOG_LINE,
  FR_PLATE,
  FR_RAW,
  FR_SAY,
  FR_SCREEN,
  FR_SLOT,
  FR_SOLO,
  FR_STEPS,
  FR_TIME,
  FR_TIME_FROM,
  FR_TITLE,
  type StepState,
  frStepBoxClass,
  frStepClass,
} from "../../ui/pages/first-run.ts"
import { tc } from "../tui-copy.ts"
import { AgentRow } from "./agent-row.tsx"
import { accountOf, sourceOf, tintOf } from "./agents.ts"
import { FirstDraft, firstDraft, takeFirstDraft } from "./first-draft.tsx"
import { LackLine, asked, lackPressLabel, solveLack } from "./lack.tsx"
import { setUpAgent } from "./set-up-path.ts"
import { signInTo } from "./sign-in.ts"
import {
  type Have,
  LACK_NAME,
  type Lack,
  type WelcomeEnv,
  clock,
  firstAgent,
  haveOf,
  hostOf,
  lacksOf,
  offline,
  stageOf,
} from "./stages.ts"

interface Flow {
  readonly began?: boolean
  readonly signing?: boolean
  readonly opening?: boolean
  readonly lacked?: boolean
}
export interface Only {
  readonly id: string
  readonly back: string
  readonly onBack: () => void
  readonly onSignIn: () => void
  readonly onSignedIn: (watching: boolean) => void
}
interface Row {
  readonly id: string
  readonly name: string
  readonly install?: string | null
  readonly custom?: boolean
  readonly binary?: string | null
  readonly binaryFound?: boolean | null
}

const HOLD_MS = 1400
const LEAVE_MS = 200
const LOOK_MS = 2_000
const chosen = createStore<string | null>(null)
const flows = createStore<Readonly<Record<string, Flow>>>({})
const setFlow = (id: string, next: Flow) => flows.set({ ...flows.get(), [id]: { ...flows.get()[id], ...next } })

function useEnv(model: AppModel, watch: boolean, paused: boolean) {
  const [env, setEnv] = useState<WelcomeEnv | null>(() => lastReply<WelcomeEnv>(model, "welcome.env") ?? null)
  const [rows, setRows] = useState<readonly Row[]>([])
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt is a retry trigger the body does not read
  useEffect(() => {
    if (paused) return
    let live = true
    const read = () =>
      requestRemembered<WelcomeEnv>(model, "welcome.env")
        .then((res) => {
          if (!live) return
          setEnv(res)
          setFailed(null)
        })
        .catch((err: unknown) => {
          if (live) setFailed(err instanceof Error ? err.message : String(err))
        })
    read()
    void requestRemembered<{ engines?: readonly Row[] }>(model, "engines.settings")
      .then((res) => {
        if (live) setRows(res.engines ?? [])
      })
      .catch(() => {})
    window.addEventListener("focus", read)
    const timer = watch ? setInterval(read, LOOK_MS) : undefined
    return () => {
      live = false
      window.removeEventListener("focus", read)
      clearInterval(timer)
    }
  }, [model, attempt, watch, paused])
  return { env, rows, failed, again: () => setAttempt((n) => n + 1) }
}

function Step({ state, children }: { state: StepState; children: ReactNode }) {
  return (
    <span className={frStepClass(state)} data-step={state}>
      {state === "done" ? <Mark is="check" className="text-success" /> : <i className={frStepBoxClass(state)} />}
      {children}
      {state === "done" && <span className="sr-only">{t("firstRun.stepDone")}</span>}
    </span>
  )
}

export function InstallScreen({ model, only }: { model: AppModel; only?: Only }) {
  useLocale()
  const paused = useStore(dialog) !== null && !only
  const flowsNow = useStore(flows)
  const picked = useStore(chosen)
  const asks = useStore(asked)
  const words = useStore(firstDraft)
  const watching = Object.values(flowsNow).some((flow) => flow.began || flow.signing) || Object.keys(asks).length > 0
  const { env, rows, failed, again } = useEnv(model, watching, paused)
  const id = only?.id ?? picked ?? (env ? firstAgent(env) : "claude")
  const flow = flowsNow[id] ?? {}
  const install = useEngineInstall(model, id, again)
  const icons = useEngineIcons(model)
  const [detail, setDetail] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [, beat] = useState(0)
  const touch = isTouch()

  const gone = (agent: string): boolean => rows.some((e) => e.id === agent && e.custom && e.binaryFound === false)
  const haveFor = (agent: string): Have =>
    gone(agent) ? "none" : rows.find((e) => e.id === agent)?.custom ? "ready" : env ? haveOf(env, agent) : "none"
  const have = haveFor(id)
  const lacks = env ? lacksOf(env) : []
  const legacy = env?.missing === undefined
  const busy = install.state?.busy === true || (install.state?.done === true && have === "none")
  const broke = install.state?.error !== undefined && have === "none" && flow.began === true
  const stage = stageOf({ have, lacks, began: flow.began === true, signing: flow.signing === true, busy, broke })
  const chip = env ? [...env.engines, ...env.signedOut].find((e) => e.id === id) : undefined
  const row = rows.find((e) => e.id === id)
  const name = chip?.name ?? row?.name ?? id
  const command = row?.install ?? (rows.length === 0 && id === "claude" ? "" : null)
  const blocker = lacks.find((lack) => lack.needs === "agents")
  const lackRuns = (lack: Lack) => lack.running === true || asks[lack.id] === true

  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => beat((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [busy])

  useForgetInstalled()
  const idle = useRef(true)
  idle.current = !busy && flow.signing !== true
  useEffect(
    () => () => {
      if (!idle.current) return
      flows.set({})
      chosen.set(null)
      asked.set({})
    },
    [],
  )

  const sent = useRef(false)
  const finish = (hold: number) => {
    if (sent.current) return
    sent.current = true
    setTimeout(() => setLeaving(true), hold)
    setTimeout(() => {
      if (only) {
        flows.set({})
        only.onBack()
        return
      }
      void takeFirstDraft().then((prompt) => {
        flows.set({})
        chosen.set(null)
        const repo = env?.start?.repo
        openNewSessionFrom({ engine: id, ...(repo ? { repo } : { ungrouped: true }), ...(prompt ? { prompt } : {}) })
      })
    }, hold + LEAVE_MS)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: leaves once, when the last step lands
  useEffect(() => {
    if (stage === "done") finish(HOLD_MS)
  }, [stage])

  const begin = () => {
    chosen.set(id)
    setFlow(id, { began: true, lacked: lacks.length > 0 })
    install.start()
    for (const lack of lacks) if (lack.how === "install" || lack.how === "window") solveLack(model, lack, legacy, again)
  }
  const signIn = () => {
    if (!chip || flow.opening) return
    chosen.set(id)
    setFlow(id, { began: true, signing: true, opening: true })
    only?.onSignIn()
    void signInTo(model, chip, only?.onSignedIn)
      .catch(() => setFlow(id, { signing: false }))
      .finally(() => setFlow(id, { opening: false }))
  }

  const forming: Forming = {
    body: have !== "none" ? "done" : broke ? "fail" : busy ? "run" : "idle",
    moon: have === "ready" ? "done" : have === "out" && !touch ? "wait" : "idle",
    ring: lacks.length === 0 ? "done" : lacks.some(lackRuns) ? "run" : "idle",
    outer: lacks.length === 0 ? "done" : lacks.some(lackRuns) ? "run" : "idle",
  }
  const raw = install.state?.error ?? ""
  const said = install.state?.said ?? []
  const from = sourceOf(id, hostOf(command))
  const icon = <EngineIcon icon={icons.get(id)} seed={name} large />
  const tint = tintOf(id)

  const along =
    stage === "install" && command !== null
      ? lacks.filter((lack) => ((lack.how === "window" && !touch) || lack.how === "install") && !lackRuns(lack))
      : []

  let title: ReactNode = null
  let lines: ReactNode = null
  let slot: ReactNode = null
  let foot: ReactNode = null

  const main = (field: string, label: string, press: () => void) => (
    <Button tone="primary" size="xl" data-field={field} onClick={press}>
      {label}
    </Button>
  )
  if (stage === "blocked" && blocker) {
    const label = lackPressLabel(blocker)
    title = t("firstRun.lackFirst", { what: LACK_NAME[blocker.id] })
    lines = (
      <LackLine model={model} lack={blocker} legacy={legacy} again={again} press>
        {` ${t("firstRun.lackFirstWhy")}`}
      </LackLine>
    )
    slot =
      label &&
      !(touch && blocker.how === "window") &&
      !lackRuns(blocker) &&
      main("first-run-lack", label, () => solveLack(model, blocker, legacy, again))
  } else if (stage === "install") {
    lines = (
      <p className={FR_SAY}>
        {gone(id)
          ? t("firstRun.customMissing", { program: row?.binary ?? name })
          : command === null
            ? t("firstRun.noInstall", { name })
            : accountOf(id, name)}
      </p>
    )
    slot =
      command === null ? (
        <Button size="xl" data-field="first-run-set-up" onClick={() => setUpAgent(model)}>
          {t("firstRun.engineFix")}
        </Button>
      ) : (
        main("first-run-install", t(touch ? "firstRun.installTouch" : "firstRun.install", { name }), begin)
      )
    foot = (from || along.length > 0) && (
      <>
        {from && <span>{from}</span>}
        {along.map((lack) => (
          <span key={lack.id} data-lack-along={lack.id}>
            {from && !touch && "· "}
            {t(lack.how === "window" ? "firstRun.windowAhead" : "firstRun.lackAlong", { what: LACK_NAME[lack.id] })}
          </span>
        ))}
      </>
    )
  } else if (stage === "busy") {
    title = t("firstRun.installing", { name })
    lines = (
      <>
        <p className={FR_TIME} data-field="first-run-time">
          {t("firstRun.elapsed", { time: clock(Date.now() - (install.state?.since ?? Date.now())) })}
          {from && <span className={FR_TIME_FROM}>{from}</span>}
        </p>
        <pre className={FR_LOG} data-field="first-run-log" aria-live="polite">
          {said.slice(-2).map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a tail of log lines
            <span key={i} className={FR_LOG_LINE} {...cutTip(line)}>
              {line}
            </span>
          ))}
        </pre>
      </>
    )
  } else if (stage === "failed") {
    title = t("firstRun.failed", { name, why: t(offline(raw) ? "firstRun.failNetwork" : "firstRun.failOther") })
    slot = main("first-run-retry", t("firstRun.retry"), install.start)
    foot = (
      <>
        {detail && (
          <span className={FR_RAW}>
            {raw}
            {install.state?.command && (
              <>
                <br />
                {t("firstRun.byHand", { command: install.state.command })}
              </>
            )}
          </span>
        )}
        <Button variant="link" aria-expanded={detail} onClick={() => setDetail(!detail)}>
          {t(detail ? "firstRun.less" : "firstRun.details")}
        </Button>
      </>
    )
  } else if (stage === "signin" || stage === "signing") {
    title = flow.began ? t("firstRun.installedSignIn", { name }) : null
    if (touch) lines = <p className={FR_SAY}>{t("firstRun.loginFixTouch", { command: chip?.signIn ?? id })}</p>
    else if (stage === "signing") {
      title = t("firstRun.signingTitle", { name })
      lines = <p className={FR_SAY}>{t("firstRun.signingBody")}</p>
      foot = (
        <Button variant="link" data-field="first-run-sign-again" aria-busy={flow.opening || undefined} onClick={signIn}>
          {t("firstRun.signAgain")}
        </Button>
      )
    } else {
      lines = <p className={FR_SAY}>{accountOf(id, name)}</p>
      slot = main("first-run-sign-in", t("firstRun.loginFix", { name }), signIn)
      foot = <span>{t("firstRun.signInHow")}</span>
    }
  } else if (stage === "lack") {
    title = t("firstRun.onlyLack", { name, what: lacks.map((lack) => LACK_NAME[lack.id]).join(", ") })
  } else if (stage === "ready") {
    lines = (
      <p className={FR_SAY}>
        {t(
          row?.custom ? "firstRun.customReady" : chip?.login === "unknown" ? "firstRun.loginUnknown" : "firstRun.ready",
          { name },
        )}
      </p>
    )
    slot = main("start-first-task", t(only ? "firstRun.back" : "firstRun.start"), () => finish(0))
  } else if (stage === "done") {
    title = t("firstRun.done", { name })
  }

  const began = flow.began === true || busy || broke
  if (only && !title && stage !== "blocked") title = name
  const solo = only !== undefined
  const running = install.state !== undefined
  useEffect(() => {
    if (solo && running) setFlow(id, { began: true })
  }, [solo, running, id])
  const lackStep = (lack: Lack) => (
    <Step key={lack.id} state={lackRuns(lack) ? "now" : "later"}>
      {LACK_NAME[lack.id]}
    </Step>
  )
  const side = lacks.filter((lack) => (lack !== blocker || stage !== "blocked") && !along.includes(lack))

  return (
    <div
      className={`${FIRST_RUN} ${FR_SCREEN} ${leaving ? "opacity-0" : ""}`}
      data-field={only ? "install-page" : "welcome"}
      data-stage={stage}
    >
      <div className={only ? `${FIRST_RUN_COLUMN} ${FR_SOLO}` : FIRST_RUN_COLUMN}>
        {only ? (
          only.back && (
            <Button variant="link" className="self-start" data-field="install-back" onClick={only.onBack}>
              {`‹ ${only.back}`}
            </Button>
          )
        ) : (
          <div className="flex flex-col gap-1">
            <h1 className="m-0 font-sans text-title font-semibold text-ink">{t("firstRun.title")}</h1>
            <p className={FR_SAY}>{t("firstRun.body")}</p>
          </div>
        )}
        <FormingPlate forming={forming} className={FR_PLATE} {...(tint ? { tint } : {})} />
        {!only && !began && (stage === "install" || stage === "ready" || stage === "signin") && (
          <AgentRow
            model={model}
            agents={rows.length > 0 ? rows : [{ id, name }]}
            value={id}
            have={haveFor}
            onPick={(next) => chosen.set(next)}
            onAdded={(next) => {
              chosen.set(next)
              again()
            }}
          />
        )}
        {(began || stage === "blocked") && (
          <div className={FR_STEPS} data-field="first-run-steps">
            {blocker && lackStep(blocker)}
            <Step state={have !== "none" ? "done" : blocker ? "later" : "now"}>{t("firstRun.stepInstall")}</Step>
            {lacks.filter((lack) => lack !== blocker).map(lackStep)}
            {lacks.length === 0 && flow.lacked && <Step state="done">{LACK_NAME.git}</Step>}
            <Step state={have === "ready" ? "done" : have === "out" ? "now" : "later"}>{t("firstRun.stepSignIn")}</Step>
          </div>
        )}
        {env === null ? (
          failed && (
            <p className={FR_FOOT}>
              <ErrorLine as="span">{failed}</ErrorLine>
              <Button variant="link" onClick={again}>
                {t("firstRun.retry")}
              </Button>
            </p>
          )
        ) : (
          <div className={FR_BLOCK}>
            {title && (
              <h2 className={FR_TITLE} data-field="first-run-now">
                {stage !== "blocked" && icon}
                {title}
              </h2>
            )}
            {lines}
            {slot && <div className={FR_SLOT}>{slot}</div>}
            {foot && <div className={FR_FOOT}>{foot}</div>}
            {side.map((lack) => (
              <LackLine key={lack.id} model={model} lack={lack} legacy={legacy} again={again}>
                {legacy && lack.how === "self" && ` ${tc("doctor", "fix.gitAction")}`}
                {have === "ready" && flow.began && (
                  <>
                    {" "}
                    <Button variant="link" data-field="first-run-skip" onClick={() => finish(0)}>
                      {t("firstRun.skip")}
                    </Button>
                  </>
                )}
              </LackLine>
            ))}
          </div>
        )}
        {!only && (flow.began || words !== "") && env !== null && <FirstDraft name={name} />}
      </div>
    </div>
  )
}
