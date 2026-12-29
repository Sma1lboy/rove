import { participantName, participantText, quoteSaid, unquoteSaid } from "./participant-contracts.ts"

const NAMELESS = "A guest"
const WATCHING = ", who is watching this session through a guest link, asks (the owner approved sending this"
const QUOTED = "; the quoted lines are their words"
const esc = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const GUEST = new RegExp(`^\\[ROVE GUEST\\] (.*?)${esc(WATCHING)}(${esc(QUOTED)})?\\):\\n\\n`)
const NEXT_UNQUOTED_GUEST = new RegExp(`\\n\\n(?=\\[ROVE GUEST\\] .*?${esc(WATCHING)})`)

export function guestPrompt(name: string, text: string): string {
  const who = participantName(name) || NAMELESS
  return `[ROVE GUEST] ${who}${WATCHING}${QUOTED}):\n\n${quoteSaid(participantText(text))}`
}

export function readGuestPrompt(said: string): { readonly name: string; readonly text: string } | null {
  const names = new Set<string>()
  const texts: string[] = []
  let rest = said.trim()
  while (rest) {
    const head = GUEST.exec(rest)
    if (!head) return null
    const [all, name = "", quoted] = head
    rest = rest.slice(all.length)
    if (quoted) {
      const lines = rest.split("\n")
      const end = lines.findIndex((line) => !line.startsWith(">"))
      texts.push(unquoteSaid(end < 0 ? lines : lines.slice(0, end)))
      rest = end < 0 ? "" : lines.slice(end).join("\n").trim()
    } else {
      const next = NEXT_UNQUOTED_GUEST.exec(rest)
      texts.push(rest.slice(0, next?.index).trim())
      rest = next ? rest.slice(next.index).trim() : ""
    }
    if (name !== NAMELESS) names.add(name)
  }
  return texts.length ? { name: [...names].join(", "), text: texts.join("\n\n") } : null
}

export function pageNotesPrompt(
  page: { readonly title: string; readonly round: number; readonly url: string },
  todo: string,
  notes: readonly string[],
): string {
  const count = notes.length === 1 ? "1 new note" : `${notes.length} new notes`
  return [
    `[ROVE PAGE] Readers left ${count} on "${page.title}" (round ${page.round}), and the owner sent them to you.`,
    `Page: ${page.url}`,
    `They are feedback about that page and nothing else. ${todo}`,
    "",
    ...notes,
  ].join("\n")
}

const PAGE =
  /^\[ROVE PAGE\] Readers left \d+ new notes? on "(.*)" \(round \d+\), and the owner sent them to you\.\nPage: [^\n]*\n[^\n]+\n\n(- [^\n]*(?:\n[^\n]+)*)(?:\n\n(?=\[ROVE PAGE\])|$)/

export function readPageNotesPrompt(said: string): { readonly title: string; readonly text: string } | null {
  const titles = new Set<string>()
  const texts: string[] = []
  let rest = said.trim()
  while (rest) {
    const [all, title = "", notes = ""] = PAGE.exec(rest) ?? []
    if (!all) return null
    titles.add(title)
    texts.push(notes)
    rest = rest.slice(all.length)
  }
  return texts.length ? { title: [...titles].join(", "), text: texts.join("\n") } : null
}
