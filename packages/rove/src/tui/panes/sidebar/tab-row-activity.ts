export function tabRowActivity<T>(args: {
  readonly tabId: string
  readonly tabActivities: ReadonlyMap<string, T> | undefined
}): T | undefined {
  return args.tabActivities?.get(args.tabId)
}
