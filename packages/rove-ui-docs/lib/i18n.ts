import { SITE } from "./links"
import { SITE_COPY } from "./site-copy"

export const LANGS = ["en", "zh"] as const
export type Lang = (typeof LANGS)[number]
export const HTML_LANG: Record<Lang, string> = { en: "en", zh: "zh-CN" }

export const langOf = (path: string): Lang => (path === "/zh" || path.startsWith("/zh/") ? "zh" : "en")
export const bare = (path: string): string => (langOf(path) === "zh" ? path.slice(3) || "/" : path)
export const localHref = (lang: Lang, url: string): string =>
  !url.startsWith("/") || /^\/(r\/|llms|.*\.md$)/.test(url) ? url : lang === "zh" ? `/zh${url === "/" ? "" : url}` : url

const en = {
  docs: "Docs",
  components: "Components",
  themeBuilder: "Theme builder",
  themes: "Themes",
  showcase: "Showcase",
  site: SITE_COPY.en,
  search: "Search",
  mode: "Switch between light and dark",
  language: "中文",
  languageLabel: "切换到中文",
  menu: "Menu",
  github: "Rove UI on GitHub",
  onThisPage: "On this page",
  documentation: "Documentation",
  turn: "Previous and next page",
  breadcrumb: "Breadcrumb",
  copyMarkdown: "Copy Markdown",
  copy: "Copy",
  copied: "Copied",
  copyFailed: "Could not copy",
  copyCommand: "Copy the command",
  registryJson: "Registry JSON",
  source: "Source",
  preview: "Preview",
  code: "Code",
  show: "Show",
  colours: "Colours",
  shadcnDefault: "shadcn default",
  previewOpened: "The component, opened",
  tryIt: "Try it",
  previewDark: "Show this example in dark",
  previewLight: "Show this example in light",
  previewPhone: "Show this example at phone width",
  previewWide: "Show this example at full width",
  previewReset: "Start this example again",
  previewOpen: "Open this example in its own tab",
  previewFrame: "Example at phone width",
  packageManager: "Package manager",
  byHand: "Copy the files by hand",
  footerNote: "MIT licensed. Made for",
  lostTitle: "There is no page here",
  lostBody: "The address may have a typo, or the component was renamed. Search for it, or look through the whole list.",
  browse: "Browse components",
  catalogLead: (n: number) => `${n} components. Open one for its examples, its props and the command that installs it.`,
  catalogSearch: "Search components",
  catalogHint: "Search by name or by what it does",
  catalogEmpty: (query: string) => `Nothing here matches "${query}".`,
  startFrom: "Start from",
  reset: "Reset",
  copyLight: "Copy the light colours",
  copyDark: "Copy the dark colours",
  surfaces: "A canvas holding a panel, which holds an overlay, two rows and a segmented track with a raised thumb",
  key: "Key",
  does: "What it does",
  use: "Use it",
  avoid: "Skip it",
}

const zh: typeof en = {
  docs: "文档",
  components: "组件",
  themeBuilder: "主题生成器",
  themes: "主题",
  showcase: "整页示例",
  site: SITE_COPY.zh,
  search: "搜索",
  mode: "切换浅色和深色",
  language: "EN",
  languageLabel: "Switch to English",
  menu: "菜单",
  github: "Rove UI 的 GitHub 仓库",
  onThisPage: "本页目录",
  documentation: "文档导航",
  turn: "上一页和下一页",
  breadcrumb: "所在位置",
  copyMarkdown: "复制为 Markdown",
  copy: "复制",
  copied: "已复制",
  copyFailed: "复制失败",
  copyCommand: "复制命令",
  registryJson: "Registry JSON",
  source: "源码",
  preview: "预览",
  code: "代码",
  show: "显示",
  colours: "配色",
  shadcnDefault: "shadcn 默认",
  previewOpened: "打开后的样子",
  tryIt: "试一下",
  previewDark: "用深色看这个示例",
  previewLight: "用浅色看这个示例",
  previewPhone: "用手机宽度看这个示例",
  previewWide: "用完整宽度看这个示例",
  previewReset: "让这个示例从头再来",
  previewOpen: "在新标签页打开这个示例",
  previewFrame: "手机宽度下的示例",
  packageManager: "包管理器",
  byHand: "手动复制文件",
  footerNote: "MIT 许可。为它而做：",
  lostTitle: "这里没有页面",
  lostBody: "地址可能打错了，或者组件改过名。搜一下，或者看看完整列表。",
  browse: "浏览组件",
  catalogLead: (n: number) => `共 ${n} 个组件。点开一个，看它的示例、属性和安装命令。`,
  catalogSearch: "搜索组件",
  catalogHint: "按名字或用途搜索",
  catalogEmpty: (query: string) => `没有和「${query}」匹配的组件。`,
  startFrom: "起点",
  reset: "重置",
  copyLight: "复制浅色这组",
  copyDark: "复制深色这组",
  surfaces: "画布上放着一块面板，面板里有一个浮层、两行，以及带凸起滑块的分段轨道",
  key: "按键",
  does: "作用",
  use: "适合用",
  avoid: "不适合用",
}

export const titled = (lang: Lang, title: string): string =>
  lang === "zh" ? title.replace(/,? and /g, " 和 ").replace(/, /g, "、") : title

export const UI = { en, zh }
export type Words = typeof en

export const GROUPS: Record<string, string> = {
  controls: "控件",
  fields: "输入",
  overlays: "浮层",
  "lists-and-rows": "列表和行",
  "chat-and-agents": "聊天和 agent",
  feedback: "反馈",
  phone: "手机",
  foundations: "基础",
  display: "展示",
  navigation: "导航",
  blocks: "区块",
}

export function alternates(lang: Lang, url: string) {
  const at = (one: Lang) => `${SITE}${localHref(one, url)}`
  return {
    canonical: at(lang),
    languages: { en: at("en"), "zh-CN": at("zh"), "x-default": at("en") },
    types: { "text/markdown": `${SITE}${lang === "zh" ? "/zh" : ""}${url === "/" ? "/llms.txt" : `${url}.md`}` },
  }
}

export const FRAMEWORK_WORDS: Record<Lang, Record<string, string>> = {
  en: {},
  zh: {
    "Close Search(search dialog)(aria-label)": "关闭搜索",
    "Copied Text(code block)(aria-label)": "已复制",
    "Copy Anchor Link(heading anchor)(aria-label)": "复制这一节的链接",
    "Copy Text(code block)(aria-label)": "复制",
    "Default(type table)": "默认值",
    "No Headings(table of contents)": "这一页没有小节",
    "No results found(search dialog)": "没有匹配的结果，试试组件名。",
    "On this page(table of contents)": "本页目录",
    "Open Search(search trigger)(aria-label)": "打开搜索",
    "Parameters(type table)": "参数",
    "Prop(type table)": "属性",
    "Returns(type table)": "返回值",
    "Search(search dialog)": "搜索文档",
    "Search(search trigger)": "搜索",
    "Type(type table)": "类型",
  },
}
