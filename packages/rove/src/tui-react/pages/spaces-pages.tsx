/** @jsxImportSource @opentui/react */

import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { SpaceChannels } from "@sma1lboy/rove-daemon/daemon/spaces/contract.ts"
import { lazyPage } from "../lib/lazy-page"
import { type PageComponent, type PageEntry, type PageProps, setPageSource } from "./registry"

const LazySpacePage = lazyPage(() => import("../component/space-page").then((m) => m.SpacePage))

const SPACES_ORDER = 80
const components = new Map<string, PageComponent>()

function spacePage(space: string): PageComponent {
  let component = components.get(space)
  if (!component) {
    component = (props: PageProps) => (
      <LazySpacePage orchestrator={props.orchestrator} focused={props.focused} onClose={props.onClose} space={space} />
    )
    components.set(space, component)
  }
  return component
}

export function registerSpacesPage(orchestrator: Pick<RemoteOrchestrator, "rawChannelSignal">): () => void {
  const told = orchestrator.rawChannelSignal("spaces")
  const apply = (): void => {
    const { spaces } = (told.get() as SpaceChannels["spaces"] | null) ?? { spaces: [] }
    setPageSource(
      "spaces",
      spaces.map(
        ({ space, title }, i): PageEntry => ({
          id: `space:${space}`,
          title: () => title,
          order: SPACES_ORDER + i / spaces.length,
          component: spacePage(space),
        }),
      ),
    )
  }
  apply()
  return told.subscribe(apply)
}
