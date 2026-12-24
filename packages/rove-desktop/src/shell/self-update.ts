declare const __BUILT_AT__: string | undefined

const RELEASE = "https://api.github.com/repos/Sma1lboy/rove/releases/tags/desktop"
const UPLOAD_SLACK_MS = 60 * 60_000

export interface ReleaseAsset {
  readonly name: string
  readonly updated_at: string
  readonly browser_download_url: string
}

export function builtAt(): string | null {
  return typeof __BUILT_AT__ === "string" ? __BUILT_AT__ : null
}

export function assetName(platform: string, arch: string): string | null {
  if (platform === "darwin") return `Rove-mac-${arch === "arm64" ? "arm64" : "x64"}.dmg`
  if (platform === "win32") return "Rove-win-x64.exe"
  if (platform === "linux") return "Rove-linux-x86_64.AppImage"
  return null
}

export function newerAsset(assets: readonly ReleaseAsset[], name: string, built: string): ReleaseAsset | null {
  const asset = assets.find((a) => a.name === name)
  if (!asset) return null
  return Date.parse(asset.updated_at) - Date.parse(built) > UPLOAD_SLACK_MS ? asset : null
}

export async function findUpdate(platform: string, arch: string): Promise<ReleaseAsset | null> {
  const built = builtAt()
  const name = assetName(platform, arch)
  if (!built || !name) return null
  const res = await fetch(RELEASE, { headers: { accept: "application/vnd.github+json" } })
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  const body = (await res.json()) as { assets?: ReleaseAsset[] }
  return newerAsset(body.assets ?? [], name, built)
}
