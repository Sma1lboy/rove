export function sourceCodes(src: string) {
  const codes = new Set<string>()
  const NOT_IN_TABLE = new Set(["RPC_ERROR"])
  for (const m of src.matchAll(/(?:new ApiError|\bfail)\((?:[^()]|\([^()]*\))*?,\s*"([A-Z][A-Z_]*)"/g)) {
    if (!NOT_IN_TABLE.has(m[1]!)) codes.add(m[1]!)
  }
  return codes
}
export function documentedCodes(doc: string) {
  const table = doc.slice(doc.indexOf("## Codes the CLI itself raises"))
  if (!doc.includes("## Codes the CLI itself raises")) return new Set<string>()
  const documented = new Set(Array.from(table.matchAll(/^\| `([A-Z][A-Z_]*)` \|/gm), (m) => m[1]!))
  return documented
}
