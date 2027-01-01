const BEST =
  "recommended|推荐|推薦|建议|建議|おすすめ|お勧め|推奨|추천|권장|recomendad[oa]|recommandée?|empfohlen|consigliat[oa]|рекомендуется|рекомендовано"
const SAYS_BEST = new RegExp(
  `^\\s*[(（[【](?:${BEST})[)）\\]】][\\s:：-]*|\\s*[(（[【](?:${BEST})[)）\\]】]\\s*$`,
  "iu",
)

export function askLabel(label: string, best = false): { readonly text: string; readonly best: boolean } {
  const text = label.replace(SAYS_BEST, "")
  return text && text !== label ? { text, best: true } : { text: label, best }
}
