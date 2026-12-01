import type { BuiltinModId } from "@sma1lboy/rove-daemon/plugins/builtin-mods"
import type { PageHost } from "../tui-react/pages/host-api"
import type { PageComponent } from "../tui-react/pages/registry"
import type { PageAction } from "../tui/panes/sidebar/nav-core"

export interface BundledPage {
  readonly id: string
  readonly title: (host: PageHost) => string
  readonly order: number
  readonly action?: PageAction
  readonly factory: (host: PageHost) => PageComponent
}

export interface BundledPlugin {
  readonly id: BuiltinModId
  readonly name: string
  readonly description: string
  readonly pages: readonly BundledPage[]
}
