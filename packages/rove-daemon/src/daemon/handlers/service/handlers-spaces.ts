import {
  SPACE_LIMITS,
  SPACE_REF,
  SPACE_ROLES,
  type SpaceActor,
  type SpaceAskOp,
  type SpaceBy,
  type SpaceChannels,
  SpaceError,
  type SpaceLinkRole,
  type SpaceRelay,
  type SpaceRequestName,
  type SpaceRequests,
  spaceMay,
} from "@sma1lboy/rove-mod-sdk/contract"
import type { LiveLinks } from "../../spaces/bridges.ts"
import { workOf } from "../../spaces/space-jobs.ts"
import type { Spaces } from "../../spaces/spaces.ts"
import { requireString } from "../handler-validators.ts"
import type { DaemonHandlerContext, DaemonRequestHandler } from "../handlers.ts"

const KINDS: readonly unknown[] = ["owner", "guest", "agent", "mod"] satisfies SpaceBy["kind"][]
const LINK_ROLES: readonly unknown[] = ["view", "operate"] satisfies SpaceLinkRole[]
const MOST_LINKS = 500

type Payload = Record<string, unknown>
const objectOf = (value: unknown): Payload => (typeof value === "object" && value !== null ? (value as Payload) : {})
const forbid = (why: string): never => {
  throw new SpaceError("SPACE_FORBIDDEN", why)
}

function spacesFor(ctx: DaemonHandlerContext): Spaces {
  if (ctx.from !== undefined) forbid("a space is only reachable on the computer it is on")
  if (!ctx.spaces) throw new Error("UNSUPPORTED: this daemon keeps no spaces")
  return ctx.spaces
}

function actorOf(raw: unknown, name: SpaceRequestName): SpaceActor {
  const { role, by } = objectOf(raw)
  const { kind, id, name: called } = objectOf(by)
  const known = SPACE_ROLES.find((one) => one === role)
  if (!known || !KINDS.includes(kind) || typeof id !== "string" || !id || id.length > 200 || typeof called !== "string")
    return forbid("the request does not say who is asking")
  if ((kind === "guest") !== (known !== "owner")) forbid("only a guest comes in through a link")
  if (!spaceMay(known, name)) forbid("this link cannot do that")
  return { role: known, by: { kind: kind as SpaceBy["kind"], id, name: called.slice(0, SPACE_LIMITS.personName) } }
}

function spaceOf(payload: Payload): string {
  const space = requireString(payload, "space")
  if (!SPACE_REF.test(space)) throw new SpaceError("SPACE_NOT_FOUND", `there is no space ${space.slice(0, 200)}`)
  return space
}

function count(payload: Payload, key: string): number {
  const value = payload[key]
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error(`${key} must be a whole number`)
  return value as number
}

export const isConfirmed = (payload: Payload, ctx: Pick<DaemonHandlerContext, "clientId" | "spaces">): boolean =>
  payload.confirmed === true && ctx.spaces?.bridges.isBridge(ctx.clientId) === true

function relayOf(said: unknown): SpaceRelay | undefined {
  const { origin, id } = (said ?? {}) as Partial<Record<keyof SpaceRelay, unknown>>
  const url = typeof origin === "string" && URL.canParse(origin) ? new URL(origin) : null
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) return undefined
  if (typeof id !== "string" || !/^[0-9a-f]{12}$/.test(id)) return undefined
  return { origin: url.origin, id }
}

function asked<Name extends Exclude<SpaceRequestName, "space.list" | "space.links" | "space.answer">>(
  name: Name,
  run: (
    o: { spaces: Spaces; space: string; actor: SpaceActor; payload: Payload },
    ctx: DaemonHandlerContext,
  ) => Promise<SpaceRequests[Name]["out"]>,
): DaemonRequestHandler {
  return {
    name,
    handle(payload, ctx) {
      const spaces = spacesFor(ctx)
      const actor = actorOf(payload.actor, name)
      return run({ spaces, space: spaceOf(payload), actor, payload }, ctx)
    },
  }
}

function linkRole(value: unknown): SpaceLinkRole {
  if (!LINK_ROLES.includes(value)) throw new Error("role must be view | operate")
  return value as SpaceLinkRole
}

function relayed<Op extends Exclude<SpaceAskOp, "space.links.list">>(op: Op): DaemonRequestHandler {
  return asked(op, ({ spaces, space, payload }) => {
    const answer = spaces.bridges.request(op, { space, role: linkRole(payload.role) })
    return answer as Promise<SpaceRequests[Op]["out"]>
  })
}

function linksOf(value: unknown): LiveLinks {
  if (!Array.isArray(value) || value.length > MOST_LINKS) throw new Error("links must be a list")
  return value.map((raw: unknown) => {
    const link = objectOf(raw)
    return { id: requireString(link, "id"), space: spaceOf(link), role: linkRole(link.role) }
  })
}

export const SPACE_HANDLERS: readonly DaemonRequestHandler[] = [
  { name: "space.list", handle: (_payload, ctx) => spacesFor(ctx).list() },
  asked("space.open", ({ spaces, space, actor, payload }) =>
    spaces.open(space, actor, payload.since === undefined ? undefined : count(payload, "since")),
  ),
  asked("space.file", ({ spaces, space, actor, payload }) =>
    spaces.file(space, actor, count(payload, "version"), requireString(payload, "path")),
  ),
  asked("space.write", ({ spaces, space, actor, payload }) => spaces.write(space, actor, payload.writes)),
  asked("space.run", ({ spaces, space, actor, payload }, ctx) => {
    const press = {
      actor,
      job: requireString(payload, "job"),
      params: payload.params ?? {},
      confirmed: isConfirmed(payload, ctx),
    }
    return spaces.run(space, press, workOf(ctx))
  }),
  asked("space.allow", ({ spaces, space, payload }, ctx) => {
    const allowed = payload.allowed === true
    if (!allowed && payload.allowed !== false) throw new Error("allowed must be true or false")
    if (allowed && !spaces.bridges.isBridge(ctx.clientId))
      return forbid("guests are let in from the space's own page in Rove")
    return spaces.allow(space, requireString(payload, "job"), allowed)
  }),
  asked("space.report", async ({ spaces, space, actor, payload }) => {
    const errors = Array.isArray(payload.errors) ? payload.errors.filter((e) => typeof e === "string") : []
    await spaces.report(space, actor, count(payload, "version"), { ok: payload.ok === true, errors })
    return {}
  }),
  { ...asked("space.check", ({ spaces, space }) => spaces.check(space)), blocking: true },
  asked("space.versions", async ({ spaces, space }) => ({ versions: await spaces.versions(space) })),
  asked("space.restore", ({ spaces, space, actor, payload }) =>
    spaces.restore(space, actor, count(payload, "version"), payload.data === true),
  ),
  asked("space.clearShared", ({ spaces, space, actor, payload }) => {
    const { to } = payload
    if (to !== "before" && to !== "empty") throw new Error("to must be before | empty")
    return spaces.clearShared(space, actor, to)
  }),
  { ...relayed("space.share"), blocking: true },
  { ...relayed("space.unshare"), blocking: true },
  {
    ...asked("space.links.list", ({ spaces, space }) => {
      const answer = spaces.bridges.request("space.links.list", { space })
      return answer as Promise<SpaceRequests["space.links.list"]["out"]>
    }),
    blocking: true,
  },
  {
    name: "space.links",
    async handle(payload, ctx) {
      const web = requireString(payload, "web")
      if (!/^https?:\/\/[^\s/?#@]+\/?$/.test(web)) throw new Error("web must be an http address without a path")
      const relay = relayOf(payload.relay)
      const sharing = payload.sharing === true
      const said = { bridge: requireString(payload, "bridge"), web, relay, sharing, links: linksOf(payload.links) }
      const spaces = spacesFor(ctx)
      const ask = (payload: SpaceChannels["space.ask"]) => ctx.tell?.("space.ask", payload)
      await spaces.links(said, { client: ctx.clientId, ask }, ctx.gone)
      return {}
    },
  },
  {
    name: "space.answer",
    handle(payload, ctx) {
      const error = payload.error === undefined ? undefined : objectOf(payload.error)
      spacesFor(ctx).bridges.answer(
        {
          bridge: requireString(payload, "bridge"),
          id: requireString(payload, "id"),
          out: payload.out,
          ...(error ? { error: { message: String(error.message ?? "failed"), data: error.data } } : {}),
        },
        ctx.clientId,
      )
      return {}
    },
  },
]
