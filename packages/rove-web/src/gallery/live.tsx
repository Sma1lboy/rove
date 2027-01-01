import { type ReactNode, useEffect, useMemo, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import type { TabRow } from "rove-bridge/protocol"
import { BlockWorkspace } from "../blocks/block-view.tsx"
import { BotPanel } from "../bots/bot-panel.tsx"
import { BotsView } from "../bots/bots-view.tsx"
import { BridgeClient, bridgeUrl } from "../bridge.ts"
import { type Forming, FormingPlate } from "../celestial/forming.tsx"
import { DaytonaConnector } from "../connectors/daytona-connector.tsx"
import { UpdateChip, UpdateView, updateState } from "../desktop/update-view.tsx"
import { IssuesView } from "../kanban/issues-view.tsx"
import { KanbanView } from "../kanban/kanban-view.tsx"
import { AppModel } from "../model.ts"
import { ModsManager } from "../mods/mods-manager.tsx"
import { ModsView } from "../mods/mods-view.tsx"
import { NewSessionView } from "../new-session/new-session-page.tsx"
import { RailView } from "../rail/rail-view.tsx"
import { RestingPane } from "../rail/resting-pane.tsx"
import { AutoFixLine } from "../review/auto-fix-line.tsx"
import { ChecksSection } from "../review/checks-section.tsx"
import { PrChip } from "../review/pr-chip.tsx"
import { PrStrip } from "../review/pr-strip.tsx"
import { ReviewQueueView } from "../review/review-queue-view.tsx"
import { RoutinesView } from "../routines/routines-view.tsx"
import { FilesView } from "../sessions/files-view.tsx"
import { PortsStrip } from "../sessions/ports-strip.tsx"
import { ResumeActions } from "../sessions/resume-actions.tsx"
import { SessionsView } from "../sessions/sessions-view.tsx"
import { WorktreesView } from "../sessions/worktrees-view.tsx"
import { BackgroundSection } from "../settings/background-section.tsx"
import { prefsStore } from "../settings/prefs.ts"
import { AboutSection } from "../settings/settings-about.tsx"
import { AppearanceSection } from "../settings/settings-appearance.tsx"
import { BotEndpoint } from "../settings/settings-bot-endpoint.tsx"
import { BrowserSettingsSection } from "../settings/settings-browser.tsx"
import { ChatConnector } from "../settings/settings-chat-connectors.tsx"
import { GithubCard, MachinesConnector } from "../settings/settings-connectors.tsx"
import { DevSection } from "../settings/settings-dev.tsx"
import { E2bConnector } from "../settings/settings-e2b-connector.tsx"
import { EnginesSection } from "../settings/settings-engines.tsx"
import { FeedbackSection } from "../settings/settings-feedback.tsx"
import { GeneralSection } from "../settings/settings-general.tsx"
import { InboxConnector } from "../settings/settings-inbox-connector.tsx"
import { KeysSection } from "../settings/settings-keys.tsx"
import { McpConnector } from "../settings/settings-mcp-connector.tsx"
import { NotificationsSection } from "../settings/settings-notifications.tsx"
import { PhoneConnector } from "../settings/settings-phone-connector.tsx"
import { CrashBoundary } from "../shell/crash-screen.tsx"
import { WelcomePane } from "../shell/welcome-view.tsx"
import { StackStrip } from "../split/stack-strip.tsx"
import { createStore, useStore } from "../store.ts"
import { EngineFailure } from "../terminal/failure/engine-failure.tsx"
import { TabStrip } from "../terminal/tab-strip.tsx"
import { ContextView } from "../transcript/context/context-view.tsx"
import { actionDrafts } from "../ui.ts"
import { Select } from "../ui/controls/select.tsx"
import { SETTINGS_BODY } from "../ui/pages/settings.ts"
import { BLOCKS_FRAME } from "../ui/shell/blocks.ts"
import { UsageView } from "../usage/usage-page.tsx"
import { UsageChips } from "../usage/usage-view.tsx"
import { VoiceSection } from "../voice/settings-voice.tsx"
import { WidgetsSection } from "../widgets/widgets-section.tsx"
import { Tile } from "./tile.tsx"

const client = new BridgeClient(bridgeUrl(), "")
const model = new AppModel(client)
client.start()

const SECTIONS: Record<string, () => ReactNode> = {
  General: () => <GeneralSection model={model} />,
  Appearance: () => <AppearanceSection model={model} />,
  Browser: () => <BrowserSettingsSection />,
  Notifications: () => <NotificationsSection model={model} />,
  Widgets: () => <WidgetsSection client={client} />,
  Keys: () => <KeysSection model={model} />,
  Engines: () => <EnginesSection model={model} />,
  Voice: () => <VoiceSection client={client} />,
  About: () => <AboutSection client={client} />,
  Feedback: () => <FeedbackSection model={model} />,
  Developer: () => <DevSection client={client} />,
}

const CONNECTORS: Record<string, () => ReactNode> = {
  GitHub: () => <GithubCard model={model} />,
  E2B: () => <E2bConnector model={model} />,
  Daytona: () => <DaytonaConnector model={model} />,
  Lark: () => <ChatConnector model={model} id="lark" />,
  WeChat: () => <ChatConnector model={model} id="weixin" />,
  Phone: () => <PhoneConnector model={model} />,
  Computers: () => <MachinesConnector model={model} />,
  Inbox: () => <InboxConnector model={model} />,
  MCP: () => <McpConnector model={model} />,
  "Bot endpoint": () => <BotEndpoint client={client} />,
}

function On({ id, show }: { id: string; show: (task: never) => ReactNode }) {
  const task = useStore(model.tasks)?.tasks.find((row) => row.id === id)
  return task ? show(task as never) : null
}

const PAGES: Record<string, () => ReactNode> = {
  Sessions: () => <SessionsView model={model} />,
  Bots: () => <BotsView model={model} />,
  Routines: () => <RoutinesView model={model} />,
  Issues: () => <IssuesView model={model} />,
  Kanban: () => <KanbanView model={model} />,
  "PRs waiting on me": () => <ReviewQueueView model={model} />,
  Usage: () => <UsageView model={model} />,
  Worktrees: () => <WorktreesView model={model} />,
}

const FAILURES = [
  { cause: "notInstalled", engine: "Codex", vendor: "codex" },
  { cause: "signIn", engine: "Claude", fix: "claude auth login" },
  { cause: "outdated", engine: "Claude", fix: "claude update" },
  { cause: "usageLimit", engine: "Codex", output: "You've hit your usage limit. Try again at 9:00 PM." },
  { cause: "badCommand", engine: "Claude", output: "zsh:1: command not found: cluade" },
  { cause: "stopped", engine: "Claude" },
  { cause: "unknown", engine: "Claude", output: "panic: could not open the config file" },
] as const

const PANELS: Record<string, () => ReactNode> = {
  "Bot panel": () => <On id="B-ALFRED" show={(task) => <BotPanel model={model} task={task} />} />,
  Files: () => <On id="T-WORK" show={(task) => <FilesView model={model} task={task} />} />,
  Checks: () => <On id="T-LAND" show={(task) => <ChecksSection model={model} task={task} />} />,
  "Engine did not start": () => (
    <div className="flex flex-col gap-4 p-4">
      {FAILURES.map((failure) => (
        <EngineFailure
          key={failure.cause}
          model={model}
          failure={failure}
          at={{ taskId: "T-NIGHTLY", tabId: "tab-1" }}
          onRetry={() => {}}
        />
      ))}
    </div>
  ),
  "Background tasks": () => <On id="T-WORK" show={(task) => <BackgroundSection model={model} task={task} />} />,
  Context: () => <On id="B-ALFRED" show={(task) => <ContextView model={model} task={task} active />} />,
}

function Tasks({ show }: { show: (tasks: never) => ReactNode }) {
  const payload = useStore(model.tasks)
  return payload ? show(payload.tasks as never) : null
}

const FORMING: readonly Forming[] = [
  { body: "idle", ring: "idle", moon: "idle", outer: "idle" },
  { body: "run", ring: "idle", moon: "wait", outer: "idle" },
  { body: "fail", ring: "idle", moon: "idle", outer: "idle" },
  { body: "done", ring: "done", moon: "done", outer: "done" },
]

const SHELL: Record<string, () => ReactNode> = {
  Sidebar: () => (
    <div className="flex h-full w-80 min-w-0 flex-col">
      <RailView model={model} narrow={false} />
    </div>
  ),
  "Sidebar, phone": () => (
    <div className="flex h-full w-90 min-w-0 flex-col">
      <RailView model={model} narrow />
    </div>
  ),
  "New session": () => <NewSessionView model={model} seed={{ repo: "/work/payments-api" }} />,
  Welcome: () => <WelcomePane model={model} />,
  "Planet, forming": () => (
    <div className="grid grid-cols-2 gap-4 p-4">
      {FORMING.map((forming) => (
        <FormingPlate
          key={JSON.stringify(forming)}
          forming={forming}
          tint={forming.body === "idle" ? undefined : "#D97757"}
        />
      ))}
    </div>
  ),
  Mods: () => <ModsView model={model} />,
  "Mods manager": () => <ModsManager model={model} />,
  Update: () => <UpdateView client={client} />,
}

function Scene({ enter, children }: { enter: () => () => void; children: ReactNode }) {
  const [on, setOn] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: a scene is entered once, when its tile mounts
  useEffect(() => {
    const leave = enter()
    setOn(true)
    return leave
  }, [])
  return on ? children : null
}

function put<T>(store: { get(): T; set(next: T): void }, next: T) {
  const before = store.get()
  store.set(next)
  return () => store.set(before)
}

function Tabs() {
  const [tabs, setTabs] = useState<TabRow[]>([])
  useEffect(() => {
    void client.request<{ tabs: TabRow[] }>("task.tabs", { taskId: "T-WAIT" }).then((reply) => setTabs(reply.tabs))
  }, [])
  const state = prefsStore.get()
  return (
    <Scene enter={() => put(prefsStore, { ...state, prefs: { ...state.prefs, tabStrip: "always" } })}>
      <On id="T-WAIT" show={(task) => <TabStrip model={model} task={task} tabs={tabs} />} />
    </Scene>
  )
}

function Blocks() {
  const [tabs, setTabs] = useState<TabRow[] | null>(null)
  useEffect(() => {
    void client.request<{ tabs: TabRow[] }>("task.tabs", { taskId: "T-WORK" }).then((reply) => setTabs(reply.tabs))
  }, [])
  return (
    <On
      id="T-WORK"
      show={(task) => (
        <div className={`relative flex h-96 min-w-0 flex-col ${BLOCKS_FRAME}`}>
          <BlockWorkspace model={model} task={task} tabs={tabs ?? []} tabsKnown={tabs !== null} active />
        </div>
      )}
    />
  )
}

function Stacked() {
  const payload = useStore(model.tasks)
  const on = "T-WORK"
  const stacked = useMemo(() => {
    if (!payload) return null
    const base: Record<string, string> = { "T-WORK": "fix/retry-failed-charges", "T-IDLE": "feat/invoice-pagination" }
    const tasks = payload.tasks.map((row) => (base[row.id] ? { ...row, baseRef: base[row.id] } : row))
    return Object.create(model, { tasks: { value: createStore({ ...payload, tasks }) } }) as AppModel
  }, [payload])
  return stacked ? <StackStrip model={stacked} taskId={on} /> : null
}

const withPorts = Object.create(model, {
  client: {
    value: Object.create(client, {
      request: {
        value: (op: string, args: unknown) =>
          op === "browser.ports"
            ? Promise.resolve({
                ports: [
                  { port: 5173, url: "http://localhost:5173", command: "vite" },
                  { port: 8787, url: "http://localhost:8787", command: "wrangler dev" },
                ],
              })
            : client.request(op, args as never),
      },
    }),
  },
}) as AppModel

const STRIPS: Record<string, () => ReactNode> = {
  Tabs: () => <Tabs />,
  "Session blocks": () => <Blocks />,
  "Stack strip": () => <Stacked />,
  "Ports strip": () => <On id="T-WORK" show={(task) => <PortsStrip model={withPorts} task={task} />} />,
  "Update chip": () => (
    <Scene
      enter={() =>
        put(updateState, {
          current: "0.9.308",
          info: { current: "0.9.308", latest: "0.9.312", hasUpdate: true, channel: "latest" },
          notes: [],
        } as never)
      }
    >
      <UpdateChip />
    </Scene>
  ),
  "Resume actions": () => (
    <Scene
      enter={() =>
        put(actionDrafts, [{ forkOf: "T-WORK" }, { runAgain: "T-IDLE" }, { retryOf: { id: "T-LAND", label: "" } }])
      }
    >
      <ResumeActions model={model} />
    </Scene>
  ),
  "PR strip": () => <On id="T-LAND" show={(task) => <PrStrip model={model} task={task} />} />,
  "PR chip": () => <Tasks show={(tasks) => <PrChip tasks={tasks} />} />,
  "Auto-fix line": () => <On id="T-LAND" show={(task) => <AutoFixLine model={model} task={task} />} />,
  "Archived pane": () => (
    <On id="T-IDLE" show={(task) => <RestingPane model={model} task={{ ...(task as TaskRow), archived: true }} />} />
  ),
  "Worktree removed pane": () => (
    <On
      id="T-IDLE"
      show={(task) => (
        <RestingPane model={model} task={{ ...(task as TaskRow), noWorktree: true, worktreeRemoved: true }} />
      )}
    />
  ),
  "Usage chips": () => <UsageChips model={model} />,
}

function Pick(props: {
  name: string
  from: string
  label: string
  of: Record<string, () => ReactNode>
  page?: boolean
}) {
  const names = Object.keys(props.of)
  const [at, setAt] = useState(names[0] as string)
  return (
    <Tile name={props.name} from={props.from} wide>
      <div className="flex w-full flex-col gap-2" data-live={at}>
        <Select
          label={props.label}
          value={at}
          picks={names.map((value) => ({ value, label: value }))}
          onPick={(next) => setAt(String(next))}
        />
        <div
          key={at}
          className={
            props.page
              ? "relative flex h-150 min-w-0 flex-col overflow-hidden"
              : `${SETTINGS_BODY} max-h-150 min-w-0 overflow-y-auto`
          }
        >
          <CrashBoundary>{props.of[at]?.()}</CrashBoundary>
        </div>
      </div>
    </Tile>
  )
}

export function LiveTiles() {
  return (
    <>
      <Pick name="Settings sections" from="settings-*.tsx, demo data" label="Section" of={SECTIONS} />
      <Pick name="Connectors" from="settings-*-connector.tsx, demo data" label="Connector" of={CONNECTORS} />
      <Pick name="Pages" from="*-view.tsx, demo data" label="Page" of={PAGES} page />
      <Pick name="Side panels" from="demo data" label="Panel" of={PANELS} page />
      <Pick name="Sidebar, new session, mods" from="demo data" label="Piece" of={SHELL} page />
      <Pick name="Session strips and chips" from="demo data" label="Strip" of={STRIPS} />
    </>
  )
}
