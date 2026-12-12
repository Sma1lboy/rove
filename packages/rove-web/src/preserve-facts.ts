const key = (line: string) =>
  line
    .trim()
    .replace(/^[-*+]\s+/, "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .toLowerCase()

export function memoryAppend(base: string, latest: string, draft: string) {
  if (!latest.startsWith(base) || !draft.trim() || /```|~~~|<!--/.test(latest) || /```|~~~|<!--/.test(draft))
    return null
  let added = latest.slice(base.length)
  if (base && !base.endsWith("\n")) {
    if (!/^\r?\n/.test(added)) return null
    added = added.replace(/^\r?\n/, "")
  }
  const seen = new Set([...base.split("\n"), ...draft.split("\n")].map(key))
  for (const line of added.replace(/\r?\n$/, "").split(/\r?\n/)) {
    if (!/^- [^\s#>*+\[~`-][^\r\n]*$/.test(line) || seen.has(key(line))) return null
    seen.add(key(line))
  }
  const newline = added.includes("\r\n") || draft.includes("\r\n") ? "\r\n" : "\n"
  return { added, combined: draft + (draft.endsWith("\n") ? "" : newline) + added }
}
