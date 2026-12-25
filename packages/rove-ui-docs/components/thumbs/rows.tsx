"use client"
import { AgentGlyph, AgentStatus } from "@sma1lboy/rove-ui/agent-status.tsx"
import { AttachThumbs } from "@sma1lboy/rove-ui/attach.tsx"
import { CardHead } from "@sma1lboy/rove-ui/card-head.tsx"
import { ChatBar, ChatChip, ContextRing, SendOrStop } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { ChatRow } from "@sma1lboy/rove-ui/chat-row.tsx"
import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { Fact, Facts } from "@sma1lboy/rove-ui/facts.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Legend } from "@sma1lboy/rove-ui/legend.tsx"
import { NavRow } from "@sma1lboy/rove-ui/nav-row.tsx"
import { PhoneGroup, PhoneListRow } from "@sma1lboy/rove-ui/phone.tsx"
import { Section } from "@sma1lboy/rove-ui/section.tsx"
import { Toggle } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { StatusDots } from "@sma1lboy/rove-ui/status-dots.tsx"
import { TaskBox } from "@sma1lboy/rove-ui/task-box.tsx"
import type { ReactNode } from "react"

const none = () => {}
const FOLDER = <Icon name="folder" size="md" className="flex-none text-muted-foreground" />

export const ROW_THUMBS: Record<string, ReactNode> = {
  "settings-rows": (
    <div className="w-63 flex-none divide-y divide-border/60 [zoom:0.9]">
      <Toggle label="Notify when done" checked onChange={none} />
      <Toggle label="Sound" checked={false} onChange={none} />
    </div>
  ),
  "nav-row": (
    <div className="flex w-44 flex-col gap-0.5">
      <NavRow icon="message" active onSelect={none}>
        Sessions
      </NavRow>
      <NavRow icon="layout-kanban" onSelect={none}>
        Kanban
      </NavRow>
    </div>
  ),
  "check-row": (
    <div className="w-full max-w-60">
      <CheckRow icon={FOLDER} name="rove" subtitle="~/code/rove" checked onToggle={none} />
      <CheckRow icon={FOLDER} name="magpie" subtitle="~/code/magpie" checked={false} onToggle={none} />
    </div>
  ),
  "task-box": (
    <ul className="m-0 flex list-none flex-col gap-1.5 pl-5 text-body">
      <li>
        <TaskBox done />
        Round half up
      </li>
      <li>
        <TaskBox done={false} />
        Add a test
      </li>
    </ul>
  ),
  facts: (
    <Facts>
      <Fact term="Engine">Claude</Fact>
      <Fact term="Branch">fix/refund-rounding</Fact>
      <Fact term="Disk" warn>
        Almost full
      </Fact>
    </Facts>
  ),
  section: (
    <div className="w-full max-w-60 text-body">
      <Section title="Open sessions" trailing="2">
        <span>Refunds round to the cent</span>
        <span>Flaky upload test</span>
      </Section>
    </div>
  ),
  "card-head": (
    <div className="w-full max-w-60">
      <CardHead
        mark={<Icon name="brand-github" size="lg" className="flex-none" />}
        name="GitHub"
        note="Push and open pull requests."
      />
    </div>
  ),
  legend: (
    <span className="max-w-48 text-meta text-muted-foreground">
      <Legend text="↑↓ move · ↵ open · esc close" />
    </span>
  ),
  "agent-status": (
    <div className="flex flex-col gap-2.5">
      <AgentStatus state="thinking" />
      <AgentStatus state="executing" label="Running tests" />
      <AgentStatus state="done" />
    </div>
  ),
  "status-dots": (
    <div className="flex items-center gap-6">
      <StatusDots look="working" />
      <StatusDots look="waiting" />
      <StatusDots look="done" />
      <StatusDots look="error" />
    </div>
  ),
  "chat-row": (
    <div>
      <ChatRow lead="ok">Read refund.ts</ChatRow>
      <ChatRow lead="failed">Run bun test</ChatRow>
      <ChatRow lead="running" doing="streaming">
        Edit refund.ts
      </ChatRow>
    </div>
  ),
  "chat-composer": (
    <div className="flex w-full max-w-64 flex-col rounded-overlay bg-control p-1.5">
      <span className="px-2 py-1.5 text-body text-subtle-foreground">Reply to the agent</span>
      <ChatBar
        start={
          <ChatChip
            icon={<Icon name="add" size="md" />}
            label="Add a file"
            title="Add a file"
            part="add"
            onClick={none}
          />
        }
        end={
          <>
            <ContextRing percent={42} label="42% of the context used" onClick={none} />
            <SendOrStop stops={false} ready busy={false} sendLabel="Send" stopLabel="Stop" onStop={none} />
          </>
        }
      />
    </div>
  ),
  attach: (
    <AttachThumbs
      items={[
        { id: "log", name: "trace.log", size: 20480 },
        { id: "notes", name: "notes.md", size: 4096 },
      ]}
    />
  ),
  phone: (
    <div className="w-full max-w-60">
      <PhoneGroup>
        <PhoneListRow
          lead={<AgentGlyph state="executing" className="text-primary" />}
          title="Refunds round"
          subtitle="fix/refund-rounding"
          onClick={none}
        />
        <PhoneListRow
          lead={<AgentGlyph state="done" className="text-success" />}
          title="Settings page"
          subtitle="feat/settings"
          onClick={none}
        />
      </PhoneGroup>
    </div>
  ),
}
