import type { EngineQuotaAccount, EngineQuotaUsage, EngineQuotaWindow } from "@sma1lboy/rove-daemon/daemon/contracts"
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

export interface Message {
  readonly role: "user" | "assistant" | "system"
  readonly blocks: readonly ContentBlock[]
  readonly timestamp: string
  readonly sessionId: string
  readonly via?: MessageVia
  /** First reply of a turn the engine started on its own schedule, with no prompt from anyone. */
  readonly scheduled?: true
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
}

export type EngineContextSnapshot = Pick<
  EngineUsageSnapshot,
  "context_tokens" | "context_tokens_approximate" | "context_window_tokens" | "context_parts"
>

export type ContextPart = {
  readonly key: string
  readonly tokens: number
  readonly label?: string
  readonly items?: readonly { readonly name: string; readonly tokens: number }[]
  readonly itemCount?: number
  readonly deferred?: true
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
