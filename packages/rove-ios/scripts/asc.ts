import { createHash, createPrivateKey, sign } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"

const APP = "6840226486"
const BETA_GROUP = "Testers"
const USAGE = `bun scripts/asc.ts <command>
  status                         store version state, newest builds and their TestFlight state
  shots <en-US dir> <zh-Hans dir> replace the 6.9" iPhone screenshots of the editable version
  submit <build>                 wait for the build, attach it to the editable version, submit for App Review
  beta <build> [what's new]      add the build to the external group and submit it for beta review
  tester <email>                 invite a tester to the external group`

const { ASC_KEY_ID: kid, ASC_ISSUER_ID: iss, ASC_KEY_PATH: keyPath } = process.env
if (!kid || !iss || !keyPath) throw new Error("set ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_PATH (~/.zshenv)")

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url")
function token() {
  const now = Math.floor(Date.now() / 1000)
  const head = `${b64({ alg: "ES256", kid, typ: "JWT" })}.${b64({ iss, iat: now, exp: now + 1100, aud: "appstoreconnect-v1" })}`
  const sig = sign("sha256", Buffer.from(head), {
    key: createPrivateKey(readFileSync(keyPath!)),
    dsaEncoding: "ieee-p1363",
  })
  return `${head}.${sig.toString("base64url")}`
}

// biome-ignore lint/suspicious/noExplicitAny: App Store Connect JSON:API payloads
type J = any
async function api(method: string, path: string, body?: J, quiet = false): Promise<J> {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  })
  const text = await r.text()
  const j = text ? JSON.parse(text) : {}
  if (!r.ok && !quiet) {
    console.error(method, path, r.status)
    for (const e of j.errors ?? []) {
      console.error(" ", e.code, e.detail ?? e.title)
      for (const x of Object.entries(e.meta?.associatedErrors ?? {}))
        console.error("   ", JSON.stringify(x).slice(0, 1500))
    }
  }
  return { ...j, ok: r.ok }
}

const rel = (type: string, id: string) => ({ data: { type, id } })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function editableVersion() {
  const r = await api("GET", `/v1/apps/${APP}/appStoreVersions?filter[platform]=IOS&limit=5`)
  const live = new Set(["READY_FOR_SALE", "REMOVED_FROM_SALE", "REPLACED_WITH_NEW_VERSION"])
  const v = r.data.find((d: J) => !live.has(d.attributes.appStoreState))
  if (!v) throw new Error("no editable App Store version: create the next version in App Store Connect first")
  return v
}

async function build(version: string, waitValid = false) {
  for (let i = 0; i < 60; i++) {
    const b = (await api("GET", `/v1/builds?filter[app]=${APP}&filter[version]=${version}`)).data[0]
    if (b && (!waitValid || b.attributes.processingState === "VALID")) return b
    if (b?.attributes.processingState === "INVALID") throw new Error(`build ${version} is INVALID`)
    console.log(`build ${version}: ${b?.attributes.processingState ?? "not uploaded yet"}`)
    await sleep(15000)
  }
  throw new Error(`build ${version} did not become VALID`)
}

async function group() {
  const g = (await api("GET", `/v1/betaGroups?filter[app]=${APP}&filter[name]=${BETA_GROUP}`)).data[0]
  if (!g) throw new Error(`no beta group named ${BETA_GROUP}`)
  return g
}

async function status() {
  const v = await editableVersion().catch(() => null)
  if (v) console.log("version", v.attributes.versionString, v.attributes.appStoreState)
  const r = await api("GET", `/v1/builds?filter[app]=${APP}&sort=-uploadedDate&limit=5&include=buildBetaDetail`)
  for (const b of r.data) {
    const d = r.included?.find((x: J) => x.id === b.relationships.buildBetaDetail.data?.id)
    console.log("build", b.attributes.version, b.attributes.processingState, d?.attributes.externalBuildState ?? "")
  }
}

async function shots(enDir: string, zhDir: string) {
  const dirs: Record<string, string> = { "en-US": enDir, "zh-Hans": zhDir }
  const v = await editableVersion()
  for (const loc of (await api("GET", `/v1/appStoreVersions/${v.id}/appStoreVersionLocalizations`)).data) {
    const dir = dirs[loc.attributes.locale]
    if (!dir) continue
    const sets = (await api("GET", `/v1/appStoreVersionLocalizations/${loc.id}/appScreenshotSets`)).data
    let set = sets.find((s: J) => s.attributes.screenshotDisplayType === "APP_IPHONE_67")
    set ??= (
      await api("POST", "/v1/appScreenshotSets", {
        data: {
          type: "appScreenshotSets",
          attributes: { screenshotDisplayType: "APP_IPHONE_67" },
          relationships: { appStoreVersionLocalization: rel("appStoreVersionLocalizations", loc.id) },
        },
      })
    ).data
    for (const old of (await api("GET", `/v1/appScreenshotSets/${set.id}/appScreenshots`)).data)
      await api("DELETE", `/v1/appScreenshots/${old.id}`)
    for (const f of readdirSync(dir)
      .filter((f) => f.endsWith(".png"))
      .sort()) {
      const buf = readFileSync(`${dir}/${f}`)
      const shot = (
        await api("POST", "/v1/appScreenshots", {
          data: {
            type: "appScreenshots",
            attributes: { fileName: f, fileSize: buf.length },
            relationships: { appScreenshotSet: rel("appScreenshotSets", set.id) },
          },
        })
      ).data
      for (const op of shot.attributes.uploadOperations) {
        const headers = Object.fromEntries(op.requestHeaders.map((h: J) => [h.name, h.value]))
        const r = await fetch(op.url, {
          method: op.method,
          headers,
          body: buf.subarray(op.offset, op.offset + op.length),
        })
        if (!r.ok) throw new Error(`upload ${f}: ${r.status}`)
      }
      const md5 = createHash("md5").update(buf).digest("hex")
      await api("PATCH", `/v1/appScreenshots/${shot.id}`, {
        data: { type: "appScreenshots", id: shot.id, attributes: { uploaded: true, sourceFileChecksum: md5 } },
      })
    }
    await sleep(8000)
    const now = (await api("GET", `/v1/appScreenshotSets/${set.id}/appScreenshots`)).data
    console.log(
      loc.attributes.locale,
      now.map((s: J) => `${s.attributes.fileName}:${s.attributes.assetDeliveryState?.state}`).join(" "),
    )
  }
}

async function submit(version: string) {
  const v = await editableVersion()
  const b = await build(version, true)
  await api("PATCH", `/v1/appStoreVersions/${v.id}/relationships/build`, rel("builds", b.id))
  const open = await api(
    "GET",
    `/v1/reviewSubmissions?filter[app]=${APP}&filter[state]=READY_FOR_REVIEW&filter[platform]=IOS`,
  )
  const rs =
    open.data[0] ??
    (
      await api("POST", "/v1/reviewSubmissions", {
        data: { type: "reviewSubmissions", attributes: { platform: "IOS" }, relationships: { app: rel("apps", APP) } },
      })
    ).data
  const item = await api("POST", "/v1/reviewSubmissionItems", {
    data: {
      type: "reviewSubmissionItems",
      relationships: {
        reviewSubmission: rel("reviewSubmissions", rs.id),
        appStoreVersion: rel("appStoreVersions", v.id),
      },
    },
  })
  if (!item.ok) return
  const done = await api("PATCH", `/v1/reviewSubmissions/${rs.id}`, {
    data: { type: "reviewSubmissions", id: rs.id, attributes: { submitted: true } },
  })
  console.log("review submission", done.data?.attributes.state)
}

async function beta(version: string, whatsNew?: string) {
  const b = await build(version, true)
  const g = await group()
  await api("POST", `/v1/betaGroups/${g.id}/relationships/builds`, { data: [{ type: "builds", id: b.id }] })
  if (whatsNew) {
    const l = (await api("GET", `/v1/builds/${b.id}/betaBuildLocalizations`)).data[0]
    if (l)
      await api("PATCH", `/v1/betaBuildLocalizations/${l.id}`, {
        data: { type: "betaBuildLocalizations", id: l.id, attributes: { whatsNew } },
      })
    else
      await api("POST", "/v1/betaBuildLocalizations", {
        data: {
          type: "betaBuildLocalizations",
          attributes: { locale: "en-US", whatsNew },
          relationships: { build: rel("builds", b.id) },
        },
      })
  }
  await api("POST", "/v1/betaAppReviewSubmissions", {
    data: { type: "betaAppReviewSubmissions", relationships: { build: rel("builds", b.id) } },
  })
  console.log("beta", (await api("GET", `/v1/builds/${b.id}/buildBetaDetail`)).data.attributes.externalBuildState)
}

async function tester(email: string) {
  const g = await group()
  await api("POST", "/v1/betaTesters", {
    data: {
      type: "betaTesters",
      attributes: { email, firstName: "", lastName: "" },
      relationships: { betaGroups: { data: [{ type: "betaGroups", id: g.id }] } },
    },
  })
  const t = await api("GET", `/v1/betaTesters?filter[email]=${encodeURIComponent(email)}`)
  console.log(JSON.stringify(t.data.map((d: J) => [d.attributes.email, d.attributes.state])))
}

const [cmd, a, b] = process.argv.slice(2)
const run: Record<string, () => Promise<void>> = {
  status,
  shots: () => shots(a, b),
  submit: () => submit(a),
  beta: () => beta(a, b),
  tester: () => tester(a),
}
if (!run[cmd] || (cmd !== "status" && !a) || (cmd === "shots" && !b)) {
  console.log(USAGE)
  process.exit(1)
}
await run[cmd]()
