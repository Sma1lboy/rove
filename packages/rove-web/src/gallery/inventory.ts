const sources = (
  import.meta as unknown as {
    glob: (p: string, o: { eager: true; query: string; import: string }) => Record<string, string>
  }
).glob("../**/*.tsx", { eager: true, query: "?raw", import: "default" })

export interface Entry {
  readonly name: string
  readonly file: string
  readonly exported: boolean
  readonly users: number
  readonly shown: boolean
}

const RULES: readonly (readonly [RegExp, string])[] = [
  [/^cards\//, "Cards"],
  [/^ui\/(phone|connectors-phone|swipe-row|sheet|pair|haptic)/, "Phone pieces"],
  [/^ui\/(chat-composer|term-composer|composer|attach)/, "Composer"],
  [/^ui\/transcript/, "Chat and transcript"],
  [/^ui\/settings-rows/, "Settings rows"],
  [/^ui\/dialogs/, "Dialogs and menus"],
  [/^ui\//, "Primitives"],
  [/^settings-/, "Settings"],
  [/^(bot|bots)[-.]/, "Bots"],
  [/^(rail|launch|project|sidebar|pending-starts)/, "Sidebar"],
  [/^new-session/, "New session"],
  [/^(transcript|chat|screen-chat|markdown|message|gate-asks|inbox)/, "Chat and transcript"],
  [/^(composer|term-|voice|note-composer|attach)/, "Composer"],
  [/^(diff|preview|files|checks|background|artifact|context|panel|side-panel|compare-diff)/, "Side panels"],
  [/^routine/, "Routines"],
  [/^(kanban|issues|review-queue|workitem)/, "Issues and Kanban"],
  [/^(machines|engine|browser)/, "Machines, engines, browser"],
  [
    /^(pr-|attempts|auto-fix|ports|stack-strip|starts-chip|status-bar|tab-strip|review-tray|resume-actions|session-action|preparing)/,
    "Session strips and status",
  ],
  [
    /^(chip-row|selector-field|suggest-field|source-switch|row-tokens|link-badges|mentions|prefix-guide|file-mode)/,
    "Shared pieces outside src/ui",
  ],
  [/^(decode-text|outbox)/, "Chat and transcript"],
  [/^(pair-wait|show-pair)/, "Phone, guest, sign-in"],
  [/(dialog|dialogs|prompt|overlays|palette|search|menu|taskops)/, "Dialogs and menus"],
  [/^(mods|theme)/, "Mods and themes"],
  [/^(phone|guest|login|connect|crash)/, "Phone, guest, sign-in"],
  [
    /-view\.tsx$|^(usage|update|welcome|app|workspace|desktop-|mac-terminal|pages-host|document-title|split|celestial|archived|release-notes)/,
    "Pages and shell",
  ],
]

const category = (file: string): string => RULES.find(([rule]) => rule.test(file))?.[1] ?? "Other"

function scan(): ReadonlyMap<string, readonly Entry[]> {
  const files = Object.entries(sources)
    .map(([path, text]) => [path.replace(/^\.\.\//, ""), text] as const)
    .filter(([file]) => !file.startsWith("./") && !file.startsWith("wall/") && !file.startsWith("demo/"))
  const shown = new Set<string>()
  for (const [path, text] of Object.entries(sources)) {
    if (!path.startsWith("./")) continue
    for (const line of text.matchAll(/import \{([^}]+)\} from "\.\.\/([^"]+\.tsx)"/g))
      for (const name of (line[1] as string).split(",")) shown.add(`${line[2]}:${name.replace(/\btype\b/, "").trim()}`)
  }
  const out = new Map<string, Entry[]>()
  for (const [file, text] of files) {
    for (const found of text.matchAll(/^(export )?function ([A-Z][A-Za-z0-9]*)[(<]/gm)) {
      const name = found[2] as string
      const word = new RegExp(`\\b${name}\\b`)
      const users = found[1] ? files.filter(([other, body]) => other !== file && word.test(body)).length : 0
      const list = out.get(category(file)) ?? []
      list.push({ name, file, exported: found[1] !== undefined, users, shown: shown.has(`${file}:${name}`) })
      out.set(category(file), list)
    }
  }
  return new Map([...out].sort(([a], [b]) => a.localeCompare(b)))
}

export const INVENTORY = scan()
