interface UngroupedFlags {
  readonly kind?: string
  readonly noProject?: boolean
  readonly title?: string
}

export const isUngrouped = (task: UngroupedFlags): boolean => task.kind === "dir" && task.noProject === true

export const isUnnamedUngrouped = (task: UngroupedFlags): boolean => isUngrouped(task) && !task.title
