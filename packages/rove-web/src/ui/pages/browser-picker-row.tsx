import { CheckRow, type PickProps } from "@sma1lboy/rove-ui/check-row.tsx"
import type { DesktopBrowserImportSourceId } from "../../browser/desktop-browser.ts"
import { BrowserLogo } from "../brand/browser-logo.tsx"

export const BROWSER_PICK_LIST = "flex flex-col divide-y divide-border overflow-hidden rounded-overlay bg-secondary"

export function BrowserPickerRow({
  sourceId,
  ...props
}: PickProps & { readonly sourceId: DesktopBrowserImportSourceId }) {
  return <CheckRow {...props} icon={<BrowserLogo id={sourceId} size="md" />} />
}
