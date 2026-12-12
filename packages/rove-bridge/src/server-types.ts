import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-daemon/daemon/protocol"
import type { ModPaneView } from "@sma1lboy/rove-daemon/mods/mod-tree"
import type { AccessVerifier } from "./cf-access.ts"
import type { CredentialSockets } from "./credential-sockets.ts"
import type { DispatchFeed } from "./dispatch-feed.ts"
import type { EngineEventFeed } from "./engine-events.ts"
import type { TaskFeed } from "./feed.ts"
import type { LocalPortProxy, ProxyWsConn } from "./local-proxy.ts"
import type { NoticeFeed } from "./notices.ts"
import type { BridgeApi, OpTable } from "./ops/types.ts"
import type { PairingGate, Where } from "./pairing-gate.ts"
import type { PanelFeed } from "./panels.ts"
import type { Peer } from "./peer.ts"
import type { PromptFeed } from "./prompts.ts"
import type { PairedPhone } from "./protocol.ts"
import type { Credential, PushHub } from "./push.ts"
import type { RoveOps } from "./rove-ops.ts"
import type { RowStatusFeed } from "./row-status.ts"
import type { SignIn } from "./sign-in.ts"
import type { TabFeed } from "./tab-feed.ts"
import type { PtyHostClient, TerminalForwarder } from "./terminal.ts"
import type { TranscriptFeed } from "./transcript-feed.ts"
import type { WebLogin } from "./web-login.ts"
import type { WebRoot } from "./web-static.ts"

export interface BridgeDeps {
  readonly token: string
  readonly deviceOf?: (presented: string | null) => string | null
  readonly pairingGate?: PairingGate
  readonly relayOrigin?: () => string
  readonly relayPeer?: () => Promise<Where>
  readonly pairPhone?: () => { link: string; device: string; server: string; code: string; expiresAt: string }
  readonly relayHolder?: () => ((op: string, args: Readonly<Record<string, unknown>>) => Promise<unknown>) | null
  readonly phones?: {
    seen(credential: Credential, userAgent?: string): void
    list(): readonly PairedPhone[]
    forget(device: string): boolean
  }
  readonly sockets?: CredentialSockets
  readonly guests?: Pick<import("./guest.ts").GuestLinks, "share" | "stop" | "list">
  readonly ops: RoveOps
  readonly feed: Pick<TaskFeed, "current" | "refresh" | "subscribe">
  readonly notices?: Pick<NoticeFeed, "subscribe">
  readonly prompts?: Pick<PromptFeed, "subscribe">
  readonly panels?: Pick<PanelFeed, "subscribe">
  readonly engineEvents?: Pick<EngineEventFeed, "subscribe">
  readonly mods?: {
    current(): readonly ModPaneView[]
    subscribe(listener: (panes: readonly ModPaneView[]) => void): () => void
  }
  readonly dispatches?: Pick<DispatchFeed, "current" | "subscribe">
  readonly tabs?: Pick<TabFeed, "subscribe">
  readonly transcripts?: Pick<TranscriptFeed, "subscribe" | "poke">
  readonly rowStatus?: Pick<RowStatusFeed, "setViewing" | "noteInput">
  readonly openPty: () => PtyHostClient
  readonly openMachinePty?: (alias: string) => Promise<PtyHostClient>
  readonly roveVersion: string
  readonly access?: AccessVerifier
  readonly log?: (line: string) => void
  readonly api: BridgeApi
  readonly invoke?: (verb: string, params: ApiParams, machine?: string) => Promise<ApiEnvelope>
  readonly areaOps?: OpTable
  readonly web?: WebRoot
  readonly login?: WebLogin
  readonly signIn?: SignIn
  readonly publicHost?: string | null
  readonly push?: Pick<PushHub, "publicKey" | "subscribe" | "unsubscribe" | "subscribed" | "setVisible">
  readonly tokenInQuery?: boolean
  readonly localProxy?: LocalPortProxy
}

export type SocketConn = Conn | ProxyWsConn

export interface Conn {
  readonly peer: Peer
  readonly viewer: string
  readonly who: string
  readonly credential: Credential
  readonly openedAt: number
  lastOp: string
  enginesProbed: boolean
  terminal: TerminalForwarder | null
  machineTerminals: Map<string, Promise<TerminalForwarder>>
  streamOwner: Map<string, TerminalForwarder>
  unsubscribeTasks: (() => void) | null
  unsubscribeTabs: (() => void) | null
  unsubscribeNotices: (() => void) | null
  unsubscribeMods: (() => void) | null
  unsubscribePrompts: (() => void) | null
  unsubscribeDispatches: (() => void) | null
  unsubscribePanels: (() => void) | null
  unsubscribeEngineEvents: (() => void) | null
  transcriptSubs: Map<string, () => void>
}
