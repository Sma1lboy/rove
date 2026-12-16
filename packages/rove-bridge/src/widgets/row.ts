import type { WidgetFace } from "@sma1lboy/rove-mod-sdk/contract"

export interface WidgetRow {
  readonly widget: string
  readonly mod: string
  readonly title: string
  readonly scope: string
  readonly state: "off" | "on" | "paused"
  readonly id?: string
  readonly ask: readonly { readonly name: string; readonly label: string }[]
  readonly allowed: readonly string[]
  readonly lockOn: boolean
  readonly at?: number
  readonly expiresAt?: number
  readonly error?: string
  readonly home?: WidgetFace
  readonly lock?: WidgetFace
}

export interface WidgetsPayload {
  readonly widgets: readonly WidgetRow[]
}
