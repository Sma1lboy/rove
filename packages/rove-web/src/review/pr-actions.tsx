import { Button, CAP_CENTRED } from "@sma1lboy/rove-ui/button.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Arrive, Swap } from "@sma1lboy/rove-ui/motion.tsx"
import { PENDING_BLOCK } from "@sma1lboy/rove-ui/stale.tsx"
import { type ReactNode, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { agentOf, askAgent, showEngine } from "../new-session/engine-prefill.ts"
import { panelExpanded } from "../panels/panel-layout.ts"
import { archiveFlow } from "../sessions/archive/archive-flow.tsx"
import { fixChecksFlow, landFlow } from "../sessions/task-flows.tsx"
import { useNarrow } from "../shell/layout.ts"
import { tc } from "../shell/tui-copy.ts"
import { useStore } from "../store.ts"
import { isChatMode } from "../transcript/chat-mode.ts"
import { openMenu } from "../ui.ts"
import { codeHost } from "./code-home.ts"
import { type CommitShown, commitNow, useCommit } from "./commit-run.ts"
import { mergePrFlow } from "./merge-pr.tsx"
import { type PrAction, asksForPr, prActions, prWait } from "./pr-strip.ts"

const PR_READ_MS = 30_000

const TITLE: Record<PrAction, (task: TaskRow) => string> = {
  commit: () => t("files.stripCommit"),
  conflicts: () => t("files.stripConflicts"),
  fixCI: () => tc("tasks", "menu.fixChecks"),
  comments: () => t("files.stripComments"),
  behind: () => t("files.stripBehind"),
  land: (task) => (codeHost(task) ? t("taskops.publishButton") : tc("tasks", "menu.land")),
  merge: () => t("mergePr.button"),
  archive: () => t("files.stripArchive"),
}

function act(model: AppModel, task: TaskRow, action: PrAction): Promise<void> {
  if (action === "commit") return commitNow(model, task.id)
  if (action === "archive") return archiveFlow(model, task)
  if (action === "land") return landFlow(model, task)
  if (action === "merge") return Promise.resolve(mergePrFlow(model, task))
  if (action === "fixCI") return fixChecksFlow(model, task.id)
  return askAgent(model, task.id, action)
}

export interface PrButton {
  readonly action: PrAction
  readonly label: string
  readonly title: string
  readonly busy: boolean
  readonly paused?: boolean
  readonly off: boolean
  readonly run: () => void
}

export interface PrStripState {
  readonly buttons: readonly PrButton[]
  readonly commit: CommitShown | null
  readonly reading: boolean
  readonly waits: boolean
}

export function usePrStrip(
  model: AppModel,
  task: TaskRow,
  { waits = false, hidden = false }: { readonly waits?: boolean; readonly hidden?: boolean } = {},
): PrStripState {
  const [pressed, setPressed] = useState<PrAction | null>(null)
  const commit = useCommit(model, task)
  const read = useRemembered<{ readonly pr: unknown }>(
    model,
    "pr.check",
    !hidden && asksForPr(task) ? { taskId: task.id, branch: task.branch } : null,
    { poll: PR_READ_MS },
  )
  const prRead = read.failed || (read.value !== undefined && !read.stale && !read.value.pr)
  const open = prActions(task, prRead)
  const doing = commit?.kind === "doing" ? commit : null
  const actions = doing && !open.includes("commit") ? (["commit", ...open] as const) : open
  const labelOf = (action: PrAction) => {
    if (action === "commit" && doing) return t(doing.queued ? "files.commitQueued" : "files.committing")
    return action === "land" && !codeHost(task) ? tc("worktrees", "land.button") : TITLE[action](task)
  }
  const buttons = actions.map((action): PrButton => {
    const busy = action === "commit" ? doing !== null : pressed === action
    return {
      action,
      label: labelOf(action),
      title: TITLE[action](task),
      busy,
      ...(busy && action === "commit" && doing?.asks ? { paused: true } : {}),
      off: !busy && (doing !== null || pressed !== null),
      run: () => {
        if (doing || pressed !== null) return
        if (action === "commit") return void act(model, task, action)
        setPressed(action)
        void act(model, task, action).finally(() => setPressed((cur) => (cur === action ? null : cur)))
      },
    }
  })
  return { buttons, commit, reading: prActions(task).length > open.length, waits: waits && prWait(task) !== null }
}

export function PrButtons({ strip, boxed = false }: { strip: PrStripState; boxed?: boolean }) {
  const [first, second, ...rest] = strip.buttons
  const locked = strip.buttons.some((button) => button.busy)
  const draw = ({ action, label, title, busy, paused, off, run }: PrButton, box: boolean) => (
    <Button
      key={action}
      variant={box ? undefined : "pill"}
      className={`motion-safe:animate-fade-in aria-busy:cursor-default aria-busy:active:scale-100 ${box ? "" : `min-h-7 disabled:opacity-50 ${boxed ? "px-1.75 font-medium text-foreground!" : "pl-3.5"}`}`}
      title={title}
      aria-busy={(busy && !paused) || undefined}
      disabled={off || paused}
      data-pr-action={action}
      data-words={boxed ? undefined : ""}
      onClick={run}
    >
      <Swap on={label} className="inline-flex items-center gap-1 whitespace-nowrap">
        <span className={CAP_CENTRED}>{label}</span>
        {busy && !paused && <Dots />}
      </Swap>
    </Button>
  )
  return (
    <>
      {strip.reading && <span className={`mx-1.75 h-3.5 w-8 ${PENDING_BLOCK}`} aria-hidden="true" />}
      {rest.length > 0 && (
        <Button
          variant="icon"
          title={t("menu.more")}
          aria-label={t("menu.more")}
          aria-haspopup="menu"
          disabled={locked}
          onClick={(e) =>
            openMenu(
              e,
              rest.map(({ title, run }) => ({ label: title, run })),
            )
          }
        >
          <Icon name="more" />
        </Button>
      )}
      {second && draw(second, false)}
      {first && draw(first, boxed)}
    </>
  )
}

const NEEDS_GITHUB: ReadonlySet<string> = new Set(["stale", "draft", "review", "noChecks", "unstable", "blocked"])
const NEWS = "m-0 min-w-0 font-sans text-meta whitespace-normal"
const always = () => true

function WaitLine({ task }: { task: TaskRow }) {
  const wait = prWait(task)
  if (!wait) return null
  return (
    <p key={wait} className={`${NEWS} pb-2 text-muted-foreground motion-safe:animate-fade-in`}>
      {t(`files.wait.${wait}`, { base: task.pr?.baseRef ?? "?" })}
      {NEEDS_GITHUB.has(wait) && task.pr?.url && (
        <>
          {" "}
          <a href={task.pr.url} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">
            {t("files.wait.open")}
          </a>
        </>
      )}
    </p>
  )
}

function useEngineInView(model: AppModel, task: TaskRow, tabId: string | undefined): boolean {
  const covered = useNarrow()
  const expanded = useStore(panelExpanded)
  const shown = useStore(model.selection)
  if (covered || expanded || shown.taskId !== task.id) return false
  return tabId === undefined || isChatMode(task.id) || shown.tabId === tabId
}

function AgentLine(props: {
  model: AppModel
  task: TaskRow
  tabId?: string
  bad?: boolean
  text: string
}) {
  const { model, task, tabId, bad = false, text } = props
  const inView = useEngineInView(model, task, tabId)
  const tone = bad ? "text-destructive" : "text-foreground"
  const said = (
    <>
      <span className={`flex-none ${tone}`}>
        <Icon name={bad ? "alert-triangle" : "message"} />
      </span>
      <span
        className={`line-clamp-3 min-w-0 narrow:line-clamp-2 wrap-anywhere ${tone}`}
        title={text}
        role={bad ? "alert" : "status"}
      >
        {text}
      </span>
    </>
  )
  const box = `${NEWS} flex w-full items-center gap-2 text-left`
  return (
    <Arrive plain fresh leave={always}>
      <div className="pb-2">
        {inView ? (
          <p className={box}>{said}</p>
        ) : (
          <Button
            variant="row"
            className={`${box} group/see cursor-pointer touch:min-h-11`}
            onClick={() => showEngine(model, task.id, tabId)}
          >
            {said}
            <span className="ml-auto flex flex-none items-center gap-0.5 text-muted-foreground transition-colors duration-120 group-hover/see:text-foreground motion-reduce:transition-none">
              <span className="narrow:sr-only">{t("files.commitSee", { agent: agentOf(task) })}</span>
              <Mark is="fold" />
            </span>
          </Button>
        )}
      </div>
    </Arrive>
  )
}

export function CommitDone({ strip }: { strip: PrStripState }) {
  if (strip.commit?.kind !== "done") return null
  return (
    <output className="flex-none font-sans text-meta whitespace-nowrap text-success motion-safe:animate-fade-in">
      <Mark is="check" /> {t("files.committed")}
    </output>
  )
}

export function prNews(model: AppModel, task: TaskRow, strip: PrStripState): ReactNode {
  const { commit, waits } = strip
  const lines = [
    commit?.kind === "failed" && (
      <AgentLine
        key="failed"
        model={model}
        task={task}
        tabId={commit.tabId}
        bad
        text={commit.why ? t("files.commitFailedWhy", { why: commit.why }) : t("files.commitFailed")}
      />
    ),
    commit?.kind === "doing" && commit.asks && (
      <AgentLine
        key="asks"
        model={model}
        task={task}
        tabId={commit.tabId}
        text={t("files.commitAsks", { agent: agentOf(task) })}
      />
    ),
    waits && <WaitLine key="waits" task={task} />,
  ].filter(Boolean)
  return lines.length > 0 ? lines : null
}
