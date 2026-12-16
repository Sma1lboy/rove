import type { DesktopBrowserImportSourceId } from "../browser/desktop-browser.ts"
import { BrowserLogo } from "./browser-logo.tsx"
import { CheckRow, type PickProps } from "./check-row.tsx"

export const BROWSER_PICK_LIST =
  "flex flex-col divide-y divide-border overflow-hidden rounded-sm border-hairline border-border bg-secondary"

export function BrowserPickerRow({
  sourceId,
  ...props
}: PickProps & { readonly sourceId: DesktopBrowserImportSourceId }) {
  return <CheckRow {...props} icon={<BrowserLogo id={sourceId} size="md" />} />
}
