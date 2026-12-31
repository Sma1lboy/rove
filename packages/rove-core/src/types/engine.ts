import type {
  EngineQuotaAccount,
  EngineQuotaUsage,
  EngineQuotaWindow,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { BotReact } from "../cards/react.ts"
import type { ContentBlock } from "./content"
import type { EngineTerminalPresentation } from "./terminal-presentation"

export type { EngineQuotaAccount, EngineQuotaUsage, EngineQuotaWindow }
export type { ContentBlock } from "./content"

export interface EngineCapabilities {
  readonly firstPromptImages?:
    | { readonly kind: "paste"; readonly ready: (screen: string, count: number) => boolean }
    | {
        readonly kind: "argv"
        readonly build: (argv: readonly string[], images: readonly string[], text: string) => readonly string[]
      }
  readonly preparePromptSubmission?: (prompt: string) => string | null
  readonly beforePromptSubmit?: string
  readonly queuedPromptNow?: { readonly offer: string; readonly key: string }
  readonly pasteMenuLines?: number
  readonly terminalPresentation?: EngineTerminalPresentation
  readonly interruptSequence?: string
  readonly cursorImageEnv?: Readonly<Record<string, string>>
  readonly inlineImageEnv?: Readonly<Record<string, string>>
}

export interface EngineIdentity {
  readonly shortName: string
}

export type MessageVia = (
  | { readonly connector: "weixin" | "lark"; readonly owner: boolean; readonly sender?: string }
  | { readonly connector: "mod"; readonly modId: string; readonly owner: false; readonly sender: string }
  | {
      readonly connector: "participant"
      readonly participantId: string
      readonly owner: false
      readonly sender: string
    }
  | { readonly connector: "guest"; readonly owner: false; readonly sender?: string }
  | { readonly connector: "page"; readonly owner: false; readonly sender: string }
  | {
      readonly connector: "inbox"
      readonly tokenId: string
      readonly channelCreatedAt?: string
      readonly owner: false
      readonly sender: string
      readonly icon?: string
    }
) & {
  readonly text: string
  readonly images?: readonly string[]
  readonly files?: readonly string[]
}

export interface FileNews {
  readonly name?: string
  readonly files: readonly {
    readonly name: string
    readonly lines: readonly string[]
    readonly deleted?: true
    readonly reread?: true
  }[]
}

export interface Message {
  readonly role: "user" | "assistant" | "system"
  readonly blocks: readonly ContentBlock[]
  readonly timestamp: string
  readonly sessionId: string
  readonly via?: MessageVia
  readonly scheduled?: true
  readonly fileNews?: FileNews
  readonly ref?: string
  readonly tag?: string
  readonly reacts?: readonly BotReact[]
  readonly usage?: {
    readonly input_tokens: number
    readonly output_tokens: number
    readonly cache_read_input_tokens?: number
    readonly cache_creation_input_tokens?: number
  }
}

export type EngineUsageSnapshot = {
  readonly input_tokens: number
  readonly output_tokens: number
  readonly cache_read_input_tokens?: number
  readonly cache_creation_input_tokens?: number
  readonly cache_creation_1h_input_tokens?: number
  readonly context_tokens?: number
  readonly context_tokens_approximate?: boolean
  readonly context_window_tokens?: number
  readonly context_parts?: readonly ContextPart[]
  readonly context_parts_estimated?: boolean
  readonly context_costs?: readonly ContextCost[]
}

export type EngineContextSnapshot = Pick<
  EngineUsageSnapshot,
  | "context_tokens"
  | "context_tokens_approximate"
  | "context_window_tokens"
  | "context_parts"
  | "context_parts_estimated"
  | "context_costs"
>

export type ContextPart = {
  readonly key: string
  readonly tokens: number
  readonly label?: string
  readonly items?: readonly { readonly name: string; readonly tokens: number }[]
  readonly itemCount?: number
  readonly deferred?: true
}

export interface ContextCostItem {
  readonly name: string
  readonly tokens: number
  readonly path?: string
}

export interface ContextCost extends ContextCostItem {
  readonly kind: "file" | "mcp" | "skills" | "agents"
  readonly count?: number
  readonly items?: readonly ContextCostItem[]
}

export interface BackgroundCommand {
  readonly id: string
  readonly command: string
  readonly outputPath: string
  readonly startedAt: string
  readonly status: "running" | "completed" | "failed" | "stopped"
  readonly endedAt?: string
  readonly exitCode?: number
}

export interface EngineHistory {
  readonly messages: readonly Message[]
  readonly usageMetrics?: EngineUsageSnapshot
}
