/**
 * `settings.appearance.*` — copy for the Settings Appearance picker and live preview.
 * Spread into `./settings.ts` so every caller keeps spelling `settings.appearance.…`.
 */

export const en = {
  appearance: {
    enabled: "On",
    disabled: "Off",
    borderFlow: "Flowing gradient",
    borderStill: "Still",
    glyphsBraille: "Braille",
    glyphsStarburst: "Starburst (needs a font with the Dingbats block)",
    glyphsAscii: "ASCII",
    titleShimmer: "Shimmer",
    titleStill: "Still",
    preview: "Workspace preview",
    tasks: "Tasks",
    terminal: "Terminal",
    files: "Files",
    testsPassed: "Tests passed",
    transparent: "Transparent background",
    opaque: "Opaque background",
    modeDark: "Dark",
    modeLight: "Light",
    modeAuto: "Auto (follow the terminal)",
    openHint: "Enter to choose an option and preview it.",
    chooseHint: "↑/↓ or j/k preview · enter apply · esc cancel",
    importFromTerminal: "Import from {terminal}",
    themePackage: "· package: colours here, layout and components in the web client",
    syncFromTerminal: "Sync from {terminal}",
  },
}

export const zh: typeof en = {
  appearance: {
    enabled: "开启",
    disabled: "关闭",
    borderFlow: "流动渐变",
    borderStill: "静止",
    glyphsBraille: "盲文点",
    glyphsStarburst: "星芒（需要含 Dingbats 符号区的字体）",
    glyphsAscii: "ASCII",
    titleShimmer: "流光",
    titleStill: "静止",
    preview: "工作区预览",
    tasks: "任务",
    terminal: "终端",
    files: "文件",
    testsPassed: "测试通过",
    transparent: "透明背景",
    opaque: "不透明背景",
    modeDark: "深色",
    modeLight: "浅色",
    modeAuto: "自动（跟随终端）",
    openHint: "按 Enter 打开选项和预览。",
    chooseHint: "↑/↓ 或 j/k 预览 · enter 应用 · esc 取消",
    importFromTerminal: "从 {terminal} 导入",
    themePackage: "· 主题包：这里只画配色，布局和组件在 web 端",
    syncFromTerminal: "从 {terminal} 重新同步",
  },
}
