import { type Browser, type Page, chromium } from "playwright-core"
import { type SystemNode, nameOf, settledTree } from "./accessibility-tree.ts"
import known from "./accessibility.json"
import { atMost } from "./app.ts"
import { PAGES, openInBrowser, openOurs, serve } from "./pages.ts"
import type { Report } from "./report.ts"

const ROLES: Record<string, string> = {
  StaticText: "AXStaticText",
  button: "AXButton",
  checkbox: "AXCheckBox",
  heading: "AXHeading",
  image: "AXImage",
  link: "AXLink",
  radio: "AXRadioButton",
  radiogroup: "AXRadioGroup",
  searchbox: "AXTextField",
  separator: "AXSplitter",
  spinbutton: "AXIncrementor",
  switch: "AXCheckBox/AXSwitch",
  tab: "AXRadioButton/AXTabButton",
  tablist: "AXTabGroup",
  textbox: "AXTextField",
  article: "AXGroup/AXDocumentArticle",
  banner: "AXGroup/AXLandmarkBanner",
  dialog: "AXGroup/AXDialog",
  main: "AXGroup/AXLandmarkMain",
  navigation: "AXGroup/AXLandmarkNavigation",
  region: "AXGroup/AXLandmarkRegion",
  status: "AXGroup/AXApplicationStatus",
}
const WRAPPERS =
  /^(generic|paragraph|sectionheader|sectionfooter|LabelText|code|strong|emphasis|form|DescriptionList|definition|none)$/
const NEVER = /^(RootWebArea|InlineTextBox|term)$/
const LEAF = /^AX(Button|PopUpButton|CheckBox|RadioButton|Image|Splitter|Incrementor|TextField|TextArea)/
const clockless = (text: string) => text.replace(/\d{1,2}:\d\d/g, "0:00")

interface Line {
  role: string
  name: string
  value?: unknown
  help?: string
  states: string[]
}

const line = (depth: number, x: Line) =>
  clockless(
    [
      `${"  ".repeat(depth)}${x.role}`,
      JSON.stringify(x.name),
      x.value === undefined || x.value === "" ? "" : `= ${x.value}`,
      x.help ? `(${x.help})` : "",
      ...x.states,
    ]
      .filter(Boolean)
      .join(" "),
  )

function fromBrowser(nodes: any[]): string[] {
  const byId = new Map(nodes.map((node) => [node.nodeId, node]))
  const out: string[] = []
  const walk = (node: any, depth: number, inLeaf: boolean) => {
    const role: string = node.role?.value
    const props = new Map<string, any>((node.properties ?? []).map((p: any) => [p.name, p.value.value]))
    const name = role === "StaticText" ? (node.name?.value ?? "") : (node.name?.value ?? "").trim()
    const help = node.description?.value === name ? "" : node.description?.value
    const bare = WRAPPERS.test(role) && !name && !help && !props.get("focusable")
    if (!node.ignored && !NEVER.test(role) && !bare && !(inLeaf && !props.get("focusable"))) {
      const x = browserLine(role, name, help, node.value?.value, props)
      out.push(line(depth, x))
      depth++
      inLeaf ||= LEAF.test(x.role)
    }
    for (const id of node.childIds ?? []) if (byId.has(id)) walk(byId.get(id), depth, inLeaf)
  }
  walk(nodes[0], 0, false)
  return out
}

function browserLine(role: string, name: string, help: string, value: unknown, props: Map<string, any>): Line {
  let ax = ROLES[role] ?? "AXGroup"
  if (role === "button" && props.has("pressed")) ax = "AXCheckBox/AXToggle"
  if (role === "button" && props.has("hasPopup")) ax = "AXPopUpButton"
  if (role === "textbox" && props.get("multiline")) ax = "AXTextArea"
  if (role === "searchbox") ax = "AXTextField/AXSearchField"
  const chosen = props.get("checked") ?? props.get("pressed") ?? props.get("selected")
  if (role === "heading") value = props.get("level")
  if (role === "StaticText") value = undefined
  if (chosen !== undefined && role !== "option")
    value = String(chosen) === "true" ? 1 : String(chosen) === "mixed" ? 2 : 0
  const states = ["disabled", "focused", "expanded"].filter((state) => String(props.get(state)) === "true")
  return { role: ax, name, help, value, states }
}

function fromSystem(nodes: SystemNode[], depth = 0): string[] {
  return nodes.flatMap((node) => {
    const states = [
      node.Enabled ? "" : "disabled",
      node.Focused ? "focused" : "",
      node.Expanded ? "expanded" : "",
    ].filter(Boolean)
    const role = node.Subrole ? `${node.Role}/${node.Subrole}` : node.Role
    const value = node.Role === "AXStaticText" ? undefined : node.Value
    return [
      line(depth, { role, name: nameOf(node), help: node.Help, value, states }),
      ...fromSystem(node.children, depth + 1),
    ]
  })
}

export function difference(theirs: string[], ours: string[]) {
  const best = Array.from({ length: theirs.length + 1 }, () => new Uint16Array(ours.length + 1))
  for (let i = theirs.length - 1; i >= 0; i--)
    for (let j = ours.length - 1; j >= 0; j--)
      best[i]![j] = theirs[i] === ours[j] ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!)
  const [missing, extra]: [string[], string[]] = [[], []]
  let [i, j] = [0, 0]
  while (i < theirs.length || j < ours.length) {
    if (i < theirs.length && j < ours.length && theirs[i] === ours[j]) {
      i++
      j++
    } else if (j >= ours.length || (i < theirs.length && best[i + 1]![j]! >= best[i]![j + 1]!))
      missing.push(theirs[i++]!)
    else extra.push(ours[j++]!)
  }
  return { same: theirs.length - missing.length, missing, extra }
}

async function browserTree(page: Page): Promise<string[]> {
  const session = await page.context().newCDPSession(page)
  const { nodes } = await session.send("Accessibility.getFullAXTree")
  return fromBrowser(nodes)
}

async function comparePage(report: Report, browser: Browser, origin: string, name: string) {
  const open = PAGES[name]!
  const [theirs, ours] = await Promise.all([
    openInBrowser(browser, origin, name, open).then(async ({ page }) => {
      const tree = await browserTree(page)
      await page.close()
      return tree
    }),
    openOurs(name, open).then(async ({ app }) => {
      try {
        return fromSystem(await settledTree(app))
      } finally {
        await app.close()
      }
    }),
  ])
  const { same, missing, extra } = difference(theirs, ours)
  const [lost, added] = (known.pages as Record<string, number[]>)[name] ?? [0, 0]
  const fine = missing.length <= lost! && extra.length <= added! && same > 40
  const counts = `${same} of ${theirs.length} the same, ${missing.length} missing (known ${lost}), ${extra.length} extra (known ${added})`
  const details =
    process.env.ROVE_MYGO_SHOW || !fine
      ? [...missing.map((x) => `- ${x.trim()}`), ...extra.map((x) => `+ ${x.trim()}`)].slice(0, 40)
      : []
  report.add(`accessibility ${name}`, fine, [counts, ...details].join("\n    "))
}

export async function checkAccessibility(report: Report, only: string[] = []) {
  const server = serve()
  const browser = await chromium.launch({ channel: "chrome", headless: true })
  const names = Object.keys(PAGES).filter((name) => !only.length || only.includes(name))
  try {
    for (const name of names)
      await report.guard(`accessibility ${name}`, () =>
        comparePage(report, browser, `http://127.0.0.1:${server.port}`, name),
      )
  } finally {
    server.stop(true)
    await atMost(5000, browser.close())
  }
}
