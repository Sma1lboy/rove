import { useState } from "react"
import { AI_FOCUS } from "../ai/copy-button"
import { ModelPicker } from "../ai/model-picker"
import { TokenUsage } from "../ai/token-usage"
import { Button } from "../button"
import { cn } from "../cn"
import { Mark } from "../glyph"
import { Icon, type IconName } from "../icon"
import { NavRow } from "../nav-row"
import { Choice, Group, IntRow, ReadOnlyRow, Row, TextRow, Toggle } from "../settings-rows"
import { DEMO_MODELS } from "./demo-data"

const PAGES: readonly { id: string; title: string; icon: IconName }[] = [
  { id: "general", title: "General", icon: "settings" },
  { id: "models", title: "Models", icon: "sparkles" },
  { id: "permissions", title: "Permissions", icon: "shield-lock" },
  { id: "usage", title: "Usage", icon: "gauge" },
]
const THEMES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const
const EFFORT = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
] as const
const ASK = [
  { value: "ask", label: "Ask every time" },
  { value: "project", label: "Allow inside the project" },
  { value: "all", label: "Allow everything" },
] as const

export function SettingsPage({ className }: { className?: string }) {
  const [page, setPage] = useState("general")
  const [theme, setTheme] = useState<string>("system")
  const [size, setSize] = useState(14)
  const [notify, setNotify] = useState(true)
  const [sound, setSound] = useState(false)
  const [model, setModel] = useState("sonnet")
  const [effort, setEffort] = useState<string>("medium")
  const [thinking, setThinking] = useState(true)
  const [ask, setAsk] = useState<string>("ask")
  const [web, setWeb] = useState(true)
  const [prefix, setPrefix] = useState("agent/")
  const [allowed, setAllowed] = useState(["bun test", "bun run lint", "git status", "git diff"])
  return (
    <div
      className={cn(
        "@container/settings h-full min-h-0 w-full min-w-0 overflow-hidden rounded-[calc(var(--radius-panel)+8px)] bg-canvas text-left font-sans text-body text-foreground",
        className,
      )}
    >
      <div className="flex size-full min-h-0 min-w-0 gap-2 p-2 @max-[40rem]/settings:flex-col">
        <nav
          aria-label="Settings"
          className="flex w-48 flex-none flex-col gap-0.5 p-2 @max-[40rem]/settings:w-full @max-[40rem]/settings:flex-row @max-[40rem]/settings:overflow-x-auto @max-[40rem]/settings:scrollbar-none @max-[40rem]/settings:gap-1 @max-[40rem]/settings:p-0"
        >
          <h2 className="m-0 px-2 pt-1 pb-3 text-title font-semibold @max-[40rem]/settings:hidden">Settings</h2>
          {PAGES.map((item) => (
            <NavRow
              key={item.id}
              icon={item.icon}
              active={page === item.id}
              onSelect={() => setPage(item.id)}
              className="flex-none @max-[40rem]/settings:min-h-11! @max-[40rem]/settings:rounded-control @max-[40rem]/settings:px-3 @max-[40rem]/settings:pr-4"
            >
              {item.title}
            </NavRow>
          ))}
        </nav>
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-thin rounded-panel bg-panel">
          <div
            key={page}
            className="mx-auto flex max-w-2xl flex-col gap-7 p-6 motion-safe:animate-rise-in @max-[40rem]/settings:p-4"
          >
            {page === "general" && (
              <>
                <Group title="Look">
                  <Choice label="Theme" value={theme} picks={THEMES} onPick={setTheme} />
                  <IntRow
                    settingId="chat-size"
                    label="Chat text size"
                    value={size}
                    min={12}
                    max={20}
                    onCommit={setSize}
                  />
                </Group>
                <Group title="When a session finishes" hint="Applies to every project.">
                  <Toggle
                    label="Send a notification"
                    hint="To this computer and to your phone."
                    checked={notify}
                    onChange={setNotify}
                  />
                  <Toggle label="Play a sound" checked={sound} disabled={!notify} onChange={setSound} />
                </Group>
                <Group title="Branches">
                  <TextRow
                    settingId="branch-prefix"
                    label="Branch prefix"
                    hint="Every session works in its own branch, like `agent/fix`."
                    placeholder="agent/"
                    clearLabel="Clear"
                    value={prefix}
                    onCommit={setPrefix}
                  />
                </Group>
              </>
            )}
            {page === "models" && (
              <Group title="New sessions">
                <Row label="Model" hint="You can change it in any session.">
                  <ModelPicker models={DEMO_MODELS} value={model} onPick={setModel} align="end" />
                </Row>
                <Choice
                  label="Thinking"
                  hint="More thinking is slower and better at hard problems."
                  value={effort}
                  picks={EFFORT}
                  onPick={setEffort}
                />
                <Toggle
                  label="Show what the model is thinking"
                  hint="Folded under each answer."
                  checked={thinking}
                  onChange={setThinking}
                />
              </Group>
            )}
            {page === "permissions" && (
              <>
                <Group title="Commands">
                  <Choice label="When an agent wants to run a command" value={ask} picks={ASK} onPick={setAsk} />
                  <Toggle
                    label="Let agents read web pages"
                    hint="They can search and open links, never sign in."
                    checked={web}
                    onChange={setWeb}
                  />
                </Group>
                <Group title="Always allowed" hint="Agents run these without asking.">
                  {allowed.length ? (
                    allowed.map((command) => (
                      <Row key={command} label={<span className="font-mono text-meta">{command}</span>} inline>
                        <button
                          type="button"
                          title={`Stop allowing ${command}`}
                          aria-label={`Stop allowing ${command}`}
                          className={cn(
                            "grid size-7 flex-none cursor-pointer place-items-center rounded-control border-none bg-transparent text-subtle-foreground transition-[color,background-color,scale] duration-120 ease-out hover:bg-accent hover:text-destructive active:scale-92 motion-reduce:transition-none touch:size-10",
                            AI_FOCUS,
                          )}
                          onClick={() => setAllowed(allowed.filter((c) => c !== command))}
                        >
                          <Mark is="x" />
                        </button>
                      </Row>
                    ))
                  ) : (
                    <Row label={<span className="text-muted-foreground">Nothing yet. Agents ask every time.</span>} />
                  )}
                </Group>
              </>
            )}
            {page === "usage" && (
              <>
                <Group title="This month">
                  <div className="p-4">
                    <TokenUsage
                      title="Tokens"
                      used={6_840_000}
                      limit={10_000_000}
                      cost="$41.20"
                      parts={[
                        { label: "Opus", tokens: 4_100_000, tone: "primary" },
                        { label: "Sonnet", tokens: 2_300_000, tone: "info" },
                        { label: "Haiku", tokens: 440_000, tone: "success" },
                      ]}
                    />
                  </div>
                </Group>
                <Group title="Plan">
                  <ReadOnlyRow label="Plan" value="Team" note="Renews on 1 January" />
                  <Row label="Spending limit" hint="Sessions pause when the month reaches it.">
                    <Button>
                      <Icon name="edit" />
                      $60.00
                    </Button>
                  </Row>
                </Group>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
