import type { DaemonRequestName, SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { TerminalForwarder } from "../feeds/terminal.ts"
import type { SpaceSeat } from "./spaces/space-feed.ts"

export type Args = Readonly<Record<string, unknown>>

export interface CodeHome {
  readonly machine: string
  readonly taskId: string
}

export interface BridgeApi {
  verb<T>(
    name: string,
    argv: readonly string[],
    machine?: string,
    once?: string,
    signal?: AbortSignal,
    progress?: (batch: unknown) => void,
  ): Promise<T>
  rpc<T>(name: DaemonRequestName, payload?: unknown, machine?: string): Promise<T>
  machineOf?(taskId: string): string | undefined
  anyMachine?(): boolean
  codeOf?(taskId: string): CodeHome | undefined
  localTask?(taskId: string): SerializedTask | undefined
  localTasks?(): readonly SerializedTask[]
}

export interface OpContext {
  readonly api: BridgeApi
  readonly streams?: ReadonlyMap<string, TerminalForwarder>
  readonly signal?: AbortSignal
  readonly progress?: (line: string) => void
  readonly notify?: (event: string, data: unknown) => void
  readonly space?: SpaceSeat | null
}

export interface OpSpec {
  readonly kind: "read" | "write"
  readonly destructive: boolean
  readonly localOnly?: true
  readonly wraps: string
  run(args: Args, ctx: OpContext): Promise<unknown>
}

export type OpTable = Readonly<Record<string, OpSpec>>
