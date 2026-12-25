import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { HOSTED_PREVIEW_HOST } from "../rove-bridge/src/transport/preview/relay-previews.ts"

const { values: flags } = parseArgs({
  options: {
    host: { type: "string", default: HOSTED_PREVIEW_HOST },
    "dry-run": { type: "boolean", default: false },
    dns: { type: "boolean", default: false },
  },
})
const HOST = flags.host as string
if (!/^\*(\.[a-z0-9-]+){2,}$/.test(HOST)) throw new Error("--host must look like *.preview.example.com")
const DRY = flags["dry-run"] === true
const NAME = HOST.slice(2).replaceAll(".", "-")
const PUBLIC = join(import.meta.dir, "public")
const REGION = "us-east-1"
const CLOUDFRONT_ZONE = "Z2FDTNDATAQYW2"
const CACHING_DISABLED = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"

// biome-ignore lint/suspicious/noExplicitAny: the aws command answers in a shape of its own for each call
type Json = Record<string, any>
type Row = { Name: string; Type: string; TTL?: number; ResourceRecords?: { Value: string }[]; AliasTarget?: Json }

const hidden = (text: string) => text.replace(/\b\d{12}\b/g, "<account>")
const say = (text: string) => console.log(hidden(text))

function aws(args: string[], input?: Json): Json {
  const all = [
    "aws",
    ...args,
    "--region",
    REGION,
    "--output",
    "json",
    ...(input ? ["--cli-input-json", JSON.stringify(input)] : []),
  ]
  const ran = Bun.spawnSync(all, { env: { ...process.env, AWS_PAGER: "" } })
  if (ran.exitCode !== 0) throw new Error(hidden(`aws ${args.slice(0, 2).join(" ")}: ${ran.stderr.toString().trim()}`))
  const text = ran.stdout.toString().trim()
  return text.startsWith("{") ? JSON.parse(text) : {}
}

function change(what: string, args: string[], input?: Json): Json {
  say(`${DRY ? "would " : ""}${what}`)
  if (!DRY) return aws(args, input)
  say(`  aws ${args.join(" ")}${input ? ` ${JSON.stringify(input, null, 2).replaceAll("\n", "\n  ")}` : ""}`)
  return {}
}

const list = <T>(items: T[]) => ({ Quantity: items.length, Items: items })

function laidOver(was: unknown, want: unknown): unknown {
  if (Array.isArray(want)) return want.map((item, i) => laidOver(Array.isArray(was) ? was[i] : undefined, item))
  if (want === null || typeof want !== "object") return want
  const under: Json = was && typeof was === "object" ? was : {}
  return {
    ...under,
    ...Object.fromEntries(Object.entries(want).map(([key, value]) => [key, laidOver(under[key], value)])),
  }
}

function headerRules(): { path: string; headers: [string, string][] }[] {
  const rules: { path: string; headers: [string, string][] }[] = []
  for (const line of readFileSync(join(PUBLIC, "_headers"), "utf8").split("\n")) {
    if (/^\//.test(line)) rules.push({ path: line.trim(), headers: [] })
    else if (line.trim())
      rules.at(-1)?.headers.push([line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()])
  }
  const covers = (wide: string, path: string) =>
    wide.endsWith("*") ? path.startsWith(wide.slice(0, -1)) : wide === path
  return rules.map(({ path }) => ({
    path,
    headers: rules.filter((r) => covers(r.path, path)).flatMap((r) => r.headers),
  }))
}

function certificate(): { arn: string; issued: boolean; record: Row | null } {
  const known = aws(["acm", "list-certificates", "--certificate-statuses", "PENDING_VALIDATION", "ISSUED"])
    .CertificateSummaryList as Json[]
  const arn: string | undefined =
    known.find((c) => c.DomainName === HOST)?.CertificateArn ??
    change(`request a certificate for ${HOST}`, [
      "acm",
      "request-certificate",
      "--domain-name",
      HOST,
      "--validation-method",
      "DNS",
    ]).CertificateArn
  if (!arn) return { arn: "<new certificate>", issued: false, record: null }
  for (let tries = 0; tries < 10; tries++) {
    const { Status, DomainValidationOptions } = aws([
      "acm",
      "describe-certificate",
      "--certificate-arn",
      arn,
    ]).Certificate
    const asked = DomainValidationOptions?.[0]?.ResourceRecord
    if (asked) {
      say(`certificate for ${HOST}: ${Status}`)
      return {
        arn,
        issued: Status === "ISSUED",
        record: { Name: asked.Name, Type: asked.Type, TTL: 300, ResourceRecords: [{ Value: asked.Value }] },
      }
    }
    Bun.sleepSync(2000)
  }
  throw new Error("the certificate names no DNS record yet; run this again")
}

function bucket(account: string): string {
  const name = `${NAME}-${createHash("sha256").update(account).digest("hex").slice(0, 8)}`
  const mine = (aws(["s3api", "list-buckets"]).Buckets as Json[]).some((b) => b.Name === name)
  if (!mine) change(`make the private bucket ${name}`, ["s3api", "create-bucket", "--bucket", name])
  const shut = { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true }
  change("keep the bucket private", ["s3api", "put-public-access-block"], {
    Bucket: name,
    PublicAccessBlockConfiguration: shut,
  })
  return name
}

function access(): string {
  const known = (aws(["cloudfront", "list-origin-access-controls"]).OriginAccessControlList?.Items ?? []) as Json[]
  const found = known.find((o) => o.Name === NAME)?.Id
  if (found) return found
  const OriginAccessControlConfig = {
    Name: NAME,
    SigningProtocol: "sigv4",
    SigningBehavior: "always",
    OriginAccessControlOriginType: "s3",
  }
  return (
    change("let only CloudFront sign for the bucket", ["cloudfront", "create-origin-access-control"], {
      OriginAccessControlConfig,
    }).OriginAccessControl?.Id ?? "<new access control>"
  )
}

function headerPolicy(name: string, headers: [string, string][]): string {
  const security: Json = {}
  const custom: Json[] = []
  for (const [header, value] of headers) {
    const lower = header.toLowerCase()
    if (lower === "content-security-policy")
      security.ContentSecurityPolicy = { Override: true, ContentSecurityPolicy: value }
    else if (lower === "x-content-type-options") security.ContentTypeOptions = { Override: true }
    else if (lower === "referrer-policy") security.ReferrerPolicy = { Override: true, ReferrerPolicy: value }
    else custom.push({ Header: header, Value: value, Override: true })
  }
  const ResponseHeadersPolicyConfig = { Name: name, SecurityHeadersConfig: security, CustomHeadersConfig: list(custom) }
  const known = (aws(["cloudfront", "list-response-headers-policies", "--type", "custom"]).ResponseHeadersPolicyList
    ?.Items ?? []) as Json[]
  const found = known.find(
    (p) => p.ResponseHeadersPolicy.ResponseHeadersPolicyConfig.Name === name,
  )?.ResponseHeadersPolicy
  if (!found)
    return (
      change(`make the header policy ${name}`, ["cloudfront", "create-response-headers-policy"], {
        ResponseHeadersPolicyConfig,
      }).ResponseHeadersPolicy?.Id ?? `<new ${name}>`
    )
  const { ETag } = aws(["cloudfront", "get-response-headers-policy", "--id", found.Id])
  change(`set the header policy ${name}`, ["cloudfront", "update-response-headers-policy"], {
    Id: found.Id,
    IfMatch: ETag,
    ResponseHeadersPolicyConfig,
  })
  return found.Id
}

function distribution(
  bucketName: string,
  cert: { arn: string; issued: boolean },
): { id: string; arn: string; domain: string } {
  const oac = access()
  const behavior = (policy: string) => ({
    TargetOriginId: "files",
    ViewerProtocolPolicy: "redirect-to-https",
    AllowedMethods: { ...list(["HEAD", "GET"]), CachedMethods: list(["HEAD", "GET"]) },
    CachePolicyId: CACHING_DISABLED,
    ResponseHeadersPolicyId: policy,
    Compress: false,
  })
  const [all, ...rest] = headerRules().map((rule, i) => ({
    path: rule.path,
    policy: headerPolicy(`${NAME}-${i}`, rule.headers),
  }))
  if (all?.path !== "/*") throw new Error("public/_headers must start with /*")
  const page = (ErrorCode: number) => ({
    ErrorCode,
    ResponsePagePath: "/404.html",
    ResponseCode: "404",
    ErrorCachingMinTTL: 0,
  })
  const want = {
    Comment: NAME,
    Enabled: true,
    HttpVersion: "http2and3",
    IsIPV6Enabled: true,
    PriceClass: "PriceClass_All",
    Aliases: cert.issued ? list([HOST]) : { Quantity: 0 },
    ViewerCertificate: cert.issued
      ? {
          CloudFrontDefaultCertificate: false,
          ACMCertificateArn: cert.arn,
          SSLSupportMethod: "sni-only",
          MinimumProtocolVersion: "TLSv1.2_2021",
        }
      : { CloudFrontDefaultCertificate: true },
    Origins: list([
      {
        Id: "files",
        DomainName: `${bucketName}.s3.${REGION}.amazonaws.com`,
        OriginAccessControlId: oac,
        S3OriginConfig: { OriginAccessIdentity: "" },
      },
    ]),
    DefaultCacheBehavior: behavior(all.policy),
    CacheBehaviors: list(rest.reverse().map((r) => ({ PathPattern: r.path, ...behavior(r.policy) }))),
    CustomErrorResponses: list([page(403), page(404)]),
  }
  const known = (aws(["cloudfront", "list-distributions"]).DistributionList?.Items ?? []) as Json[]
  const found = known.find((d) => d.Comment === NAME)
  if (!found) {
    const made = change("make the CloudFront distribution", ["cloudfront", "create-distribution"], {
      DistributionConfig: { CallerReference: NAME, ...want },
    }).Distribution
    return {
      id: made?.Id ?? "<new distribution>",
      arn: made?.ARN ?? "<new distribution>",
      domain: made?.DomainName ?? "<new distribution>.cloudfront.net",
    }
  }
  const { ETag, DistributionConfig: was } = aws(["cloudfront", "get-distribution-config", "--id", found.Id])
  for (const old of ["Certificate", "CertificateSource"]) delete was.ViewerCertificate[old]
  const next = laidOver(was, want) as Json
  if (!Bun.deepEquals(next, was))
    change("set the CloudFront distribution", ["cloudfront", "update-distribution"], {
      Id: found.Id,
      IfMatch: ETag,
      DistributionConfig: next,
    })
  return { id: found.Id, arn: found.ARN, domain: found.DomainName }
}

function upload(bucketName: string, dist: { id: string; arn: string }): void {
  const Statement = [
    {
      Effect: "Allow",
      Principal: { Service: "cloudfront.amazonaws.com" },
      Action: "s3:GetObject",
      Resource: `arn:aws:s3:::${bucketName}/*`,
      Condition: { StringEquals: { "AWS:SourceArn": dist.arn } },
    },
  ]
  change("let this distribution read the bucket", ["s3api", "put-bucket-policy"], {
    Bucket: bucketName,
    Policy: JSON.stringify({ Version: "2012-10-17", Statement }),
  })
  const files = readdirSync(PUBLIC, { recursive: true, withFileTypes: true }).filter(
    (f) => f.isFile() && f.name !== "_headers",
  )
  for (const file of files) {
    const path = join(file.parentPath, file.name)
    const key = path.slice(PUBLIC.length + 1).replace(/\/index\.html$/, "/")
    change(`upload ${key}`, [
      "s3api",
      "put-object",
      "--bucket",
      bucketName,
      "--key",
      key,
      "--body",
      path,
      "--content-type",
      Bun.file(path).type,
    ])
  }
  change("drop every cached copy", ["cloudfront", "create-invalidation", "--distribution-id", dist.id, "--paths", "/*"])
}

function dns(rows: Row[]): void {
  const zones = aws(["route53", "list-hosted-zones"]).HostedZones as Json[]
  const zone = zones
    .filter((z) => !z.Config.PrivateZone && `${HOST}.`.endsWith(`.${z.Name}`))
    .sort((a, b) => b.Name.length - a.Name.length)[0]
  if (!zone) throw new Error(`no Route53 zone here holds ${HOST}`)
  const plain = (name: string) => name.replace("\\052", "*").replace(/\.$/, "").toLowerCase()
  const now = aws(["route53", "list-resource-record-sets", "--hosted-zone-id", zone.Id]).ResourceRecordSets as Row[]
  const missing = rows.filter((row) => {
    const there = now.find((r) => plain(r.Name) === plain(row.Name) && r.Type === row.Type)
    if (!there) return true
    const target = (r: Row) => plain(r.AliasTarget?.DNSName ?? r.ResourceRecords?.[0]?.Value ?? "")
    if (target(there) !== target(row))
      throw new Error(`${row.Name} ${row.Type} already points somewhere else; nothing was changed`)
    return false
  })
  if (missing.length === 0) {
    say("DNS: every record is there")
    return
  }
  const ChangeBatch = {
    Comment: NAME,
    Changes: missing.map((ResourceRecordSet) => ({ Action: "CREATE", ResourceRecordSet })),
  }
  say(`DNS records to create in ${zone.Name}\n${JSON.stringify(ChangeBatch, null, 2)}`)
  if (flags.dns)
    change(`create ${missing.length} DNS records`, ["route53", "change-resource-record-sets"], {
      HostedZoneId: zone.Id,
      ChangeBatch,
    })
  else say("not written; pass --dns to create them")
}

const account = aws(["sts", "get-caller-identity"]).Account as string
const cert = certificate()
const files = bucket(account)
const dist = distribution(files, cert)
upload(files, dist)
const alias = (Type: string): Row => ({
  Name: `${HOST}.`,
  Type,
  AliasTarget: { HostedZoneId: CLOUDFRONT_ZONE, DNSName: `${dist.domain}.`, EvaluateTargetHealth: false },
})
dns([...(cert.record ? [cert.record] : []), alias("A"), alias("AAAA")])
say(
  `https://${dist.domain}/__rove/${cert.issued ? "" : `\nthe certificate is not issued yet; run this again once it is, so that ${HOST} is served`}`,
)
