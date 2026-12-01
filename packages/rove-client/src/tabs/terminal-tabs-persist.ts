export { terminalTabsKey } from "@sma1lboy/rove-core/state/tabs-persistence.ts"

export interface TabsSnapshotKv {
  readonly store: Record<string, unknown>
  set(key: string, value: unknown): void
}
