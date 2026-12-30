import { type Site, originOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import { type PreviewSite, asksForPage } from "./preview-gate.ts"
import { FIND_OUTER, framedBy, linkTo } from "./preview-page.ts"
import { seal } from "./sealed.ts"

export function leadsAway(req: Request, status: number, location: string | null, at: Site): string | null {
  const bodiless = [301, 302, 303].includes(status) || (req.method === "GET" && [307, 308].includes(status))
  if (!bodiless || !location || !/^(?:https?:)?\/\//i.test(location) || !asksForPage(req)) return null
  return URL.parse(location, originOf(at))?.href ?? null
}

export function leavePage(to: string, headers: Headers, site: PreviewSite | null, relayed: boolean): Response {
  const [mine, rove] = relayed
    ? [`${FIND_OUTER}\nvar mine=outer&&parent===outer;`, "location.origin"]
    : [
        "var mine=parent!==window;try{if(parent.document)mine=false}catch(_){}",
        site ? JSON.stringify(site.rove) : "location.origin",
      ]
  const target = JSON.stringify(to).replaceAll("<", "\\u003c")
  for (const name of ["location", "content-length", "content-encoding"]) headers.delete(name)
  headers.set("content-type", "text/html; charset=utf-8")
  headers.set("cache-control", "no-store")
  if (site) headers.set("content-security-policy", framedBy([site.rove]))
  else seal(headers)
  return new Response(
    `<!doctype html><meta charset="utf-8"><script>(function(){${mine}
if(!mine)return location.replace(${target});
${linkTo(rove)}
leave(${target},"replace",false);})()</script>`,
    { headers },
  )
}
