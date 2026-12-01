import { createStateCell } from "@sma1lboy/rove-core/lib/external-store.ts"

export interface PluginPageError {
  readonly pluginId: string
  readonly pageId: string
  readonly message: string
}

export const pluginPageErrorState = createStateCell<readonly PluginPageError[]>([], "plugin-page-errors")

export function pluginPageErrors(): readonly PluginPageError[] {
  return pluginPageErrorState.get()
}
