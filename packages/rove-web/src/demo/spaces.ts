import {
  MemorySpace,
  type SpaceActor,
  type SpaceChange,
  SpaceError,
  type SpaceInfo,
  type SpaceLink,
  type SpaceLinkRole,
  type SpaceRow,
  type SpaceVersion,
} from "@sma1lboy/rove-mod-sdk/contract"

const SPACE = "local.release-board/board"
const me: SpaceActor = { role: "owner", by: { kind: "owner", id: "demo", name: "Demo" } }
const query = new URLSearchParams(globalThis.location?.search)
const trouble = query.get("trouble")
const above = query.has("above") ? { placement: "chat" as const } : {}

const PAGE = `<!doctype html><meta name="viewport" content="width=device-width">
<style>body{margin:0;padding:20px;font:14px system-ui}h1{font-size:18px;margin:0 0 12px}
ul{margin:0;padding:0;list-style:none}li{padding:10px 0;border-top:1px solid #8884}</style>
<h1>Release board</h1><ul></ul>
<script type="module">await rove.ready
rove.data.on("item/", (rows) => document.querySelector("ul").replaceChildren(...rows.map(({ value }) =>
  Object.assign(document.createElement("li"), { textContent: value.text }))))</script>`

const item = (n: number, text: string) => ({ key: `item/${n}`, value: { text } })
const FIRST = [item(1, "Write the release notes"), item(2, "Try the build on a phone")]
const NOW = [...FIRST, item(3, "Tell the testers"), item(4, "Added by a guest")]

const data = new MemorySpace()
data.write(FIRST, me)
const early = data.open().rev
data.write(NOW.slice(2), me)
const late = data.open().rev
const dataAt = new Map<number, readonly { key: string; value: unknown }[]>([
  [early, FIRST],
  [late, NOW],
])

const ago = (hours: number): number => Date.now() - hours * 3_600_000
let versions: readonly SpaceVersion[] = [
  { version: 12, at: ago(3), good: true, rev: late },
  { version: 11, at: ago(4), good: false, rev: early },
  { version: 10, at: ago(26), good: true, rev: early },
  { version: 2, at: ago(28 * 24), good: true },
]
let shared = true
let links: readonly SpaceLink[] = []
let news: { event: string; data: unknown }[] = []

function info(): SpaceInfo {
  const icon = { name: "rocket" }
  const good = versions.find((one) => one.good)?.version ?? 0
  const version = versions[0]?.version ?? 0
  return { space: SPACE, title: "Release board", icon, ...above, version, good, shared }
}

const listed = () => ({ spaces: query.has("bots") ? [info()] : [] })

function put(rows: readonly { key: string; value: unknown }[]): number {
  const now = data.open() as { snapshot: { rows: readonly SpaceRow[] } }
  const gone = now.snapshot.rows.filter(({ key }) => !rows.some((row) => row.key === key))
  const writes = [...gone.map(({ key }) => ({ key, remove: true })), ...rows]
  if (writes.length === 0) return data.open().rev
  const { rev, changes }: { rev: number; changes: readonly SpaceChange[] } = data.write(writes, me)
  news.push({ event: "space.data", data: { space: SPACE, rev, changes } })
  return rev
}

function add(good: boolean, rev: number): void {
  versions = [{ version: info().version + 1, at: Date.now(), good, rev }, ...versions]
}

function restore(version: number, withData: boolean) {
  const kept = versions.find((one) => one.version === version)
  if (!kept) throw new SpaceError("SPACE_NO_VERSION", `version ${version} is not there`)
  const { rev } = data.open()
  const [newest] = versions
  dataAt.set(rev, (data.open() as { snapshot: { rows: readonly SpaceRow[] } }).snapshot.rows)
  if (withData && newest && newest.rev !== rev) add(newest.good, rev)
  if (withData && kept.rev !== undefined) put(dataAt.get(kept.rev)?.map(({ key, value }) => ({ key, value })) ?? [])
  if (version !== newest?.version) {
    const now = data.open()
    dataAt.set(now.rev, (now as { snapshot: { rows: readonly SpaceRow[] } }).snapshot.rows)
    add(kept.good, now.rev)
  }
  news.push({ event: "spaces", data: listed() })
  return { version: info().version, rev: data.open().rev }
}

function clear(to: unknown) {
  if (links.some(({ role }) => role === "operate")) throw new SpaceError("SPACE_LINK_OPEN", "stop the link first")
  if (trouble === "nocopy" && to === "before") throw new SpaceError("SPACE_NO_COPY", "the copy is gone")
  const rev = put(to === "before" ? FIRST : [])
  versions = versions.map(({ rev: _, ...one }) => one)
  shared = false
  news.push({ event: "spaces", data: listed() })
  return { rev }
}

function share(role: SpaceLinkRole) {
  const link = { id: `demo-${role}`, space: SPACE, role, createdAt: Date.now(), openedAt: null }
  links = [...links.filter((one) => one.role !== role), link]
  if (role === "operate") shared = true
  news.push({ event: "spaces", data: listed() })
  return { link, url: `https://rove.example/space/${role}` }
}

function unshare(role: unknown) {
  const stopped = links.some((one) => one.role === role)
  links = links.filter((one) => one.role !== role)
  return { stopped }
}

export function demoSpaces(op: string, args: Readonly<Record<string, unknown>>): unknown {
  if (op === "space.list") return listed()
  if (op === "space.open") return { data: data.open(), sessions: [], runs: [], jobs: [] }
  if (op === "space.file") return { size: PAGE.length, base64: btoa(PAGE) }
  if (op === "space.write") return data.write(args.writes, me)
  if (op === "space.versions") return { versions }
  if (op === "space.restore") return restore(Number(args.version), args.data === true)
  if (op === "space.links.list") return { links }
  if (op === "space.share") return share(args.role === "operate" ? "operate" : "view")
  if (op === "space.unshare") return unshare(args.role)
  if (op === "space.clearShared") return clear(args.to)
  return {}
}

export function spaceNews(): { event: string; data: unknown }[] {
  const told = news
  news = []
  return told
}
