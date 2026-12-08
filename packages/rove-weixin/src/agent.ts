import { mkdirSync } from "node:fs"
import type { AgentBinding, RoveOps } from "./commands.ts"
import type { WeixinAgentState } from "./store.ts"

export const AGENT_TITLE = "WeChat"

export function agentBrief(cli: string): string {
  return [
    "You are the owner's personal assistant, reached from WeChat through Rove. Each message they send arrives here prefixed with `[WeChat]`; a message prefixed `[WeChat from <id>]` is from someone the owner allowed to write to you, not the owner, and your reply still goes to the owner; a picture, file or video they send arrives as an `[image: <path>]`, `[file: <path>]` or `[video: <path>]` line: open the path to see it.",
    `The bridge does not read this screen: answer every message with \`${cli} weixin send "<reply>"\` (\`--file <path>\` for long text, \`--attach <path>\` to send them a picture, video or any file such as a .md), short and conclusion-first for a phone, in the language they wrote in.`,
    `You can do anything they could from a shell on this machine. For Rove itself use the rove skill and \`${cli} api\` (\`${cli} api context\` for what is running and what needs them, \`${cli} api add\` to start a task, \`${cli} api send\` to steer one).`,
    "Ask on WeChat before anything irreversible or outward-facing: merging, publishing, deleting, messaging other people.",
    "A message prefixed `[Routine <name> #<run>]` is a routine's report, not the owner: Rove does not forward it to WeChat. Decide whether it is worth their attention; if so, tell them in your own words with weixin send, otherwise stay quiet.",
    "This tab is one conversation; the owner starts a fresh one with /new.",
  ].join("\n")
}

export function agentPrompt(text: string, sender?: string): string {
  return `[WeChat${sender ? ` from ${sender}` : ""}] ${text}`
}

export interface AgentControl {
  opening(firstPrompt: string): string
  current(firstPrompt?: string): Promise<{ readonly agent: WeixinAgentState; readonly created: boolean }>
  startNew(firstPrompt?: string): Promise<WeixinAgentState>
}

export interface AgentControlDeps {
  readonly ops: RoveOps
  readonly dir: string
  readonly override: () => AgentBinding | null
  readonly read: () => WeixinAgentState | undefined
  readonly write: (agent: WeixinAgentState) => void
  readonly now: () => number
  readonly cli?: string
}

export function createAgentControl(deps: AgentControlDeps): AgentControl {
  const cli = deps.cli ?? "rove"
  const opening = (firstPrompt: string): string => `${agentBrief(cli)}\n\n${firstPrompt}`

  async function open(taskId: string, firstPrompt?: string): Promise<WeixinAgentState> {
    const previous = deps.read()
    const prompt = firstPrompt ? opening(firstPrompt) : agentBrief(cli)
    const { tab } = await deps.ops.newConversation(taskId, prompt)
    const kept = previous?.taskId === taskId ? previous.conversations : []
    const agent = {
      taskId,
      tab,
      conversations: [...kept, { tab, startedAt: deps.now() }],
      ...(previous?.taskId === taskId && previous.before ? { before: previous.before } : {}),
    }
    deps.write(agent)
    return agent
  }

  let marked: string | null = null

  async function resolveTask(): Promise<{ taskId: string; existing?: WeixinAgentState }> {
    const resolved = await findTask()
    if (marked !== resolved.taskId) {
      await deps.ops.markConnector(resolved.taskId).catch(() => {})
      marked = resolved.taskId
    }
    return resolved
  }

  async function findTask(): Promise<{ taskId: string; existing?: WeixinAgentState }> {
    const override = deps.override()
    const held = deps.read()
    if (override) {
      const stored = held
      if (stored?.taskId === override.taskId) return { taskId: override.taskId, existing: stored }
      if (override.tab) {
        const adopted = {
          taskId: override.taskId,
          tab: override.tab,
          conversations: [{ tab: override.tab, startedAt: deps.now() }],
          ...(stored ? { before: stored.before ?? stored } : {}),
        }
        deps.write(adopted)
        return { taskId: override.taskId, existing: adopted }
      }
      return { taskId: override.taskId }
    }
    const stored = held?.before ?? held
    if (held?.before) deps.write(held.before)
    const live = stored && (await deps.ops.tasks()).some((t) => t.id === stored.taskId)
    if (stored && live) return { taskId: stored.taskId, existing: stored }
    mkdirSync(deps.dir, { recursive: true, mode: 0o700 })
    return { taskId: (await deps.ops.openAgentTask(deps.dir, AGENT_TITLE)).taskId }
  }

  return {
    opening,
    async current(firstPrompt) {
      const { taskId, existing } = await resolveTask()
      if (existing) return { agent: existing, created: false }
      return { agent: await open(taskId, firstPrompt), created: true }
    },
    async startNew(firstPrompt) {
      const { taskId } = await resolveTask()
      return await open(taskId, firstPrompt)
    },
  }
}
