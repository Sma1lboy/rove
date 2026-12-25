const SAYS_BEST = /\s*[(（](recommended|推荐)[)）]\s*$/i

export function askLabel(label: string, best = false): { readonly text: string; readonly best: boolean } {
  const text = label.replace(SAYS_BEST, "")
  return text && text !== label ? { text, best: true } : { text: label, best }
}
