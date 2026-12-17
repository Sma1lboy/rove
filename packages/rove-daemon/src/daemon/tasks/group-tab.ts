export const GROUP_TAB_PREFIX = "grp-"

export const groupTab = (groupId: string): string => `${GROUP_TAB_PREFIX}${groupId}`
export const isGroupTab = (tabId: string | undefined): boolean => !!tabId?.startsWith(GROUP_TAB_PREFIX)
