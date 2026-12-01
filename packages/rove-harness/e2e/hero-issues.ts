
import { HERO_REPO } from "./hero-env.ts"
import { heroApi } from "./hero-fixture.ts"

type Story = {
  readonly title: string
  readonly body: string
  readonly status?: "hold" | "done"
  readonly task?: string
}

const STORIES: readonly Story[] = [
  {
    title: "Add a request timeout",
    body: "createClient should stop waiting after 5s and surface a typed TimeoutError.",
    task: "Add a request timeout",
  },
  {
    title: "Port the docs snippets",
    body: "Every snippet in docs/ still constructs the pre-1.0 client. Move them to createClient.",
    task: "Port the docs snippets to the new client",
  },
  {
    title: "Audit token refresh under clock skew",
    body: "A client whose clock runs fast refreshes early and thrashes the auth endpoint.",
    task: "Audit token refresh under clock skew",
  },
  {
    title: "Retry rate limits with backoff",
    body: "Treat HTTP 429 as retryable with jittered backoff, and cap total wait at 30s.",
  },
  {
    title: "Typed errors on the client surface",
    body: "Callers currently match on message strings. Export an OrbitError union instead.",
  },
  {
    title: "Cache discovery documents",
    body: "One discovery fetch per host per process, invalidated on a 401.",
    status: "hold",
  },
  {
    title: "Drop the Node 18 polyfill path",
    body: "fetch and AbortSignal.timeout are native on every supported runtime now.",
  },
  {
    title: "Streaming upload API",
    body: "Accept a ReadableStream body and stop buffering whole files in memory.",
    status: "done",
  },
  {
    title: "Move auth refresh off the request path",
    body: "Refresh in the background instead of blocking the first call after expiry.",
    status: "done",
  },
]

type Issue = { id: number; title: string }
type Task = { id: string; title: string }

function board(): Issue[] {
  return (heroApi(["issue-list", "--repo", HERO_REPO]) as { issues?: Issue[] }).issues ?? []
}

const tasks = new Map(
  ((heroApi(["list"]) as { tasks?: Task[] }).tasks ?? []).map((task) => [task.title, task.id] as const),
)
const existing = new Set(board().map((issue) => issue.title))

for (const story of STORIES) {
  if (existing.has(story.title)) {
    console.log(`[hero:issues] reusing story: ${story.title}`)
    continue
  }
  const created = heroApi(["issue-create", "--repo", HERO_REPO, "--title", story.title, "--body", story.body])
  const id = ((created as { issues?: Issue[] }).issues ?? []).find((issue) => issue.title === story.title)?.id
  if (id === undefined) throw new Error(`issue-create returned no record for ${story.title}`)

  const taskId = story.task ? tasks.get(story.task) : undefined
  if (story.task && !taskId) console.log(`[hero:issues] no task ${JSON.stringify(story.task)} yet — #${id} stays open`)
  if (taskId) heroApi(["issue-update", "--repo", HERO_REPO, "--id", String(id), "--task", taskId])
  if (story.status) heroApi(["issue-update", "--repo", HERO_REPO, "--id", String(id), "--status", story.status])
  console.log(`[hero:issues] #${id} ${story.title}${taskId ? " → in progress" : ""}`)
}

console.log(`[hero:issues] ${board().length} stories on ${HERO_REPO}`)
