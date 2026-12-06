export const DICTATE_MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform)

export const DICTATE_CODE = DICTATE_MAC ? "MetaRight" : "AltRight"
export const DICTATE_LABEL = DICTATE_MAC ? "⌘" : "Alt"
