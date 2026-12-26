import type { ApiEnvelope, ApiParams } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { ModPaneView } from "@sma1lboy/rove-daemon/mods/mod-tree.ts"
import type { AccessVerifier } from "../auth/cf-access.ts"
import type { CredentialSockets } from "../auth/credential-sockets.ts"
import type { PairingGate, Where } from "../auth/pairing-gate.ts"
import type { SignIn } from "../auth/sign-in.ts"
import type { WebLogin } from "../auth/web-login.ts"
import type { DispatchFeed } from "../feeds/dispatch-feed.ts"
import type { EngineEventFeed } from "../feeds/engine-events.ts"
import type { TaskFeed } from "../feeds/feed.ts"
import type { NoticeFeed } from "../feeds/notices.ts"
import type { PanelFeed } from "../feeds/panels.ts"
import type { PromptFeed } from "../feeds/prompts.ts"
import type { RowStatusFeed } from "../feeds/row-status.ts"
import type { TabFeed } from "../feeds/tab-feed.ts"
import type { PtyHostClient, TerminalForwarder } from "../feeds/terminal.ts"
import type { TranscriptFeed } from "../feeds/transcript-feed.ts"
import type { SpaceFeed, SpaceSeat } from "../ops/spaces/space-feed.ts"
import type { BridgeApi, OpTable } from "../ops/types.ts"
import type { RoveOps } from "../rove-ops.ts"
import type { WidgetHub } from "../widgets/hub.ts"
import type { DirectHub } from "./direct/hub.ts"
import type { LocalPortProxy, ProxyWsConn } from "./local-proxy.ts"
import type { MediaBudget } from "./media-budget.ts"
import type { Peer } from "./peer.ts"
import type { PairedPhone } from "./protocol.ts"
import type { Credential, PushHub } from "./push.ts"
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
  readonly guests?: Pick<import("../auth/guest.ts").GuestLinks, "share" | "stop" | "list">
  readonly participants?: Pick<import("../auth/participants.ts").ParticipantLinks, "invite" | "end" | "list">
  readonly ops: RoveOps
  readonly feed: Pick<TaskFeed, "current" | "refresh" | "subscribe">
  readonly notices?: Pick<NoticeFeed, "subscribe">
  readonly prompts?: Pick<PromptFeed, "subscribe" | "settle">
  readonly panels?: Pick<PanelFeed, "subscribe">
  readonly engineEvents?: Pick<EngineEventFeed, "subscribe">
  readonly mods?: {
    current(): readonly ModPaneView[]
    subscribe(listener: (panes: readonly ModPaneView[]) => void): () => void
  }
  readonly dispatches?: Pick<DispatchFeed, "current" | "subscribe">
  readonly spaces?: Pick<SpaceFeed, "join">
  readonly tabs?: Pick<TabFeed, "subscribe">
  readonly transcripts?: Pick<TranscriptFeed, "subscribe" | "poke">
  readonly rowStatus?: Pick<RowStatusFeed, "setViewing" | "noteInput"> & Partial<Pick<RowStatusFeed, "current">>
  readonly openPty: () => PtyHostClient
  readonly openMachinePty?: (alias: string) => Promise<PtyHostClient>
  readonly roveVersion: string
  readonly access?: AccessVerifier
  readonly log?: (line: string) => void
  readonly api: BridgeApi
  readonly invoke?: (verb: string, params: ApiParams, machine?: string) => Promise<ApiEnvelope>
  readonly areaOps?: OpTable
  readonly web?: WebRoot
  readonly frameAncestors?: readonly string[]
  readonly login?: WebLogin
  readonly signIn?: SignIn
  readonly publicHost?: string | null
  readonly push?: Pick<PushHub, "publicKey" | "subscribe" | "unsubscribe" | "subscribed" | "setVisible">
  readonly widgets?: Pick<WidgetHub, "subscribe" | "allow" | "stop" | "refresh">
  readonly tokenInQuery?: boolean
  readonly direct?: DirectHub
  readonly directIngress?: boolean
  readonly mediaBudget?: MediaBudget
  readonly localProxy?: LocalPortProxy
}

export type SocketConn = Conn | ProxyWsConn

export interface Conn {
  readonly peer: Peer
  readonly viewer: string
  readonly who: string
  readonly device: string
  readonly credential: Credential
  readonly pageOrigin: string | null
  readonly openedAt: number
  readonly closed: AbortController
  lastOp: string
  space: SpaceSeat | null
  enginesProbed: boolean
  nativeBrowser: boolean
  takesPieces: boolean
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
