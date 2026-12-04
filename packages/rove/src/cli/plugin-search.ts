import { fetchMarketplace } from "@sma1lboy/rove-client/lib/plugin-market.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export async function searchMarketplace(query: string | undefined): Promise<void> {
  const { entries, offline } = await fetchMarketplace(query)
  if (offline) {
    console.error(
      "(GitHub search unreachable — showing first-party plugins only. Check your connection, then retry rove plugin search.)",
    )
  }
  if (entries.length === 0) {
    console.log(query ? `no plugins match \`${query}\`` : "no plugins found")
    return
  }
  const width = Math.min(48, Math.max(...entries.map((e) => e.ref.length)) + 2)
  for (const e of entries) {
    const stars = e.stars !== undefined ? `★${e.stars}` : e.firstParty ? "first-party" : ""
    console.log(`${e.ref.padEnd(width)}${stars.padEnd(12)}${e.desc}`)
  }
  console.log(`\ninstall: ${CLI_NAME} plugin install <owner/repo[/subdir]> — browse: https://rove.run/plugins`)
}
