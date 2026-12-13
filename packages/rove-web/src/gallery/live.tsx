import { type ReactNode, useState } from "react"
import { BridgeClient, bridgeUrl } from "../bridge.ts"
import { CrashBoundary } from "../crash-screen.tsx"
import { AppModel } from "../model.ts"
import { AboutSection } from "../settings-about.tsx"
import { AppearanceSection } from "../settings-appearance.tsx"
import { BotEndpoint } from "../settings-bot-endpoint.tsx"
import { BrowserSettingsSection } from "../settings-browser.tsx"
import { ChatConnectors } from "../settings-chat-connectors.tsx"
import { GithubCard, MachinesConnector } from "../settings-connectors.tsx"
import { DevSection } from "../settings-dev.tsx"
import { E2bConnector } from "../settings-e2b-connector.tsx"
import { EnginesSection } from "../settings-engines.tsx"
import { FeedbackSection } from "../settings-feedback.tsx"
import { GeneralSection } from "../settings-general.tsx"
import { InboxConnector } from "../settings-inbox-connector.tsx"
import { KeysSection } from "../settings-keys.tsx"
import { McpConnector } from "../settings-mcp-connector.tsx"
import { NotificationsSection } from "../settings-notifications.tsx"
import { PhoneConnector } from "../settings-phone-connector.tsx"
import { RoutingSection } from "../settings-routing.tsx"
import { Select } from "../ui/select.tsx"
import { VoiceSection } from "../voice/settings-voice.tsx"
import { Tile } from "./tile.tsx"

const client = new BridgeClient(bridgeUrl(), "")
const model = new AppModel(client)
client.start()

const SECTIONS: Record<string, () => ReactNode> = {
  General: () => <GeneralSection model={model} />,
  Appearance: () => <AppearanceSection model={model} />,
  Browser: () => <BrowserSettingsSection />,
  Notifications: () => <NotificationsSection model={model} />,
  Keys: () => <KeysSection model={model} />,
  Engines: () => <EnginesSection model={model} />,
  "Auto routing": () => <RoutingSection client={client} />,
  Voice: () => <VoiceSection client={client} />,
  About: () => <AboutSection client={client} />,
  Feedback: () => <FeedbackSection model={model} />,
  Developer: () => <DevSection client={client} />,
}

const CONNECTORS: Record<string, () => ReactNode> = {
  GitHub: () => <GithubCard model={model} />,
  E2B: () => <E2bConnector model={model} />,
  "Chat apps": () => <ChatConnectors model={model} />,
  Phone: () => <PhoneConnector model={model} />,
  Computers: () => <MachinesConnector model={model} />,
  Inbox: () => <InboxConnector model={model} />,
  MCP: () => <McpConnector model={model} />,
  "Bot endpoint": () => <BotEndpoint client={client} />,
}

function Pick(props: { name: string; from: string; label: string; of: Record<string, () => ReactNode> }) {
  const names = Object.keys(props.of)
  const [at, setAt] = useState(names[0] as string)
  return (
    <Tile name={props.name} from={props.from} wide>
      <div className="flex w-full flex-col gap-2.5" data-live={at}>
        <Select
          label={props.label}
          value={at}
          picks={names.map((value) => ({ value, label: value }))}
          onPick={(next) => setAt(String(next))}
        />
        <div key={at} className="max-h-150 min-w-0 overflow-y-auto">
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
    </>
  )
}
