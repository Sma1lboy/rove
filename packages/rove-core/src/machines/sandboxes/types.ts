export const SANDBOX_PROVIDERS = ["e2b", "daytona"] as const
export type SandboxProvider = (typeof SANDBOX_PROVIDERS)[number]

export const SANDBOX_SIZES = ["small", "medium", "large"] as const
export type SandboxSize = (typeof SANDBOX_SIZES)[number]

export type SandboxKeySource = "env" | "saved" | "dotenv"

export interface SandboxRunResult {
  readonly exitCode: number
  readonly output: string
}

export interface SandboxSession {
  run(command: string, opts?: { readonly timeoutMs?: number }): Promise<SandboxRunResult>
  piped(command: string): Promise<number>
  tty(command: string): Promise<number>
}

export interface CreatedSandbox {
  readonly id: string
  readonly session: SandboxSession
  close(): Promise<void>
}

export interface SandboxDriver {
  readonly id: SandboxProvider
  readonly label: string
  readonly keyEnv: string
  readonly aliasPrefix: string
  readonly keyHint: string
  verifyKey(apiKey: string): Promise<void>
  create(
    apiKey: string,
    opts: {
      readonly githubToken?: string
      readonly size?: SandboxSize
      readonly onProgress?: (line: string) => void
    },
  ): Promise<CreatedSandbox>
  connect(apiKey: string, id: string, opts?: { readonly wake?: boolean }): Promise<SandboxSession>
  readonly idle?: {
    renew(apiKey: string, id: string): Promise<void>
    stop(apiKey: string, id: string): Promise<void>
    keptUntil(apiKey: string, id: string): Promise<string | null>
  }
  running(apiKey: string): Promise<Set<string>>
  kill(apiKey: string, id: string): Promise<void>
  setupCommand(opts: { readonly githubToken?: string }): string
}

export function isSandboxProvider(value: unknown): value is SandboxProvider {
  return typeof value === "string" && (SANDBOX_PROVIDERS as readonly string[]).includes(value)
}

export function isSandboxSize(value: unknown): value is SandboxSize {
  return typeof value === "string" && (SANDBOX_SIZES as readonly string[]).includes(value)
}
