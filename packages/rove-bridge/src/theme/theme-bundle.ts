import { realpathSync } from "node:fs"
import { dirname, resolve, sep } from "node:path"
import { scanUserThemes } from "@sma1lboy/rove-core/theme/loader.ts"
import { isThemeName } from "@sma1lboy/rove-core/theme/name.ts"
import type { LoadedThemePackage } from "@sma1lboy/rove-core/theme/package/loader.ts"
import type { ThemeSlotId } from "@sma1lboy/rove-core/theme/package/slots.ts"
import { THEME_PACKAGE_FILE } from "@sma1lboy/rove-core/theme/package/types.ts"
import type { BunPlugin } from "bun"

export interface ThemeBundleError {
  readonly id: string
  readonly file: string
  readonly slot?: ThemeSlotId
  readonly line?: number
  readonly column?: number
  readonly message: string
}

type ThemeBundleResult =
  | { readonly ok: true; readonly code: string; readonly fingerprint: string }
  | { readonly ok: false; readonly error: ThemeBundleError; readonly fingerprint: string }

const REACT_SHIM = `
const H = globalThis.__ROVE_THEME_HOST__;
if (!H || !H.React) throw new Error("Rove theme host runtime is not initialized");
const R = H.React;
export default R;
export const {
  Children, Component, Fragment, PureComponent, StrictMode, Suspense,
  cloneElement, createContext, createElement, createRef, forwardRef, isValidElement,
  lazy, memo, startTransition, useCallback, useContext, useDebugValue, useDeferredValue,
  useEffect, useId, useImperativeHandle, useInsertionEffect, useLayoutEffect, useMemo,
  useReducer, useRef, useState, useSyncExternalStore, useTransition
} = R;
`

const JSX_RUNTIME_SHIM = `
const H = globalThis.__ROVE_THEME_HOST__;
if (!H || !H.jsxRuntime) throw new Error("Rove theme JSX runtime is not initialized");
export const { Fragment, jsx, jsxs } = H.jsxRuntime;
export const jsxDEV = H.jsxRuntime.jsxDEV ?? H.jsxRuntime.jsx;
`

const HOST_SHIM = `
const H = globalThis.__ROVE_THEME_HOST__;
if (!H) throw new Error("Rove theme host runtime is not initialized");
export const ui = H.ui;
export const getTokens = H.getTokens;
export const useTokens = H.useTokens;
export default H;
`

const VIRTUAL_ENTRY = "/__rove_theme_entry__.ts"
const BUNDLE_PATH_RE = /^\/themes\/([^/]+)\/bundle\.js$/

const bundleCache = new Map<string, ThemeBundleResult>()

function buildEntrySource(pack: LoadedThemePackage): string {
  const imports: string[] = []
  const pairs: string[] = []
  pack.components.forEach((comp, i) => {
    const ident = `slot_${i}`
    const spec = JSON.stringify(comp.absPath)
    if (comp.exportName === "default") {
      imports.push(`import ${ident} from ${spec}`)
    } else {
      imports.push(`import { ${comp.exportName} as ${ident} } from ${spec}`)
    }
    pairs.push(`  ${JSON.stringify(comp.slot)}: ${ident},`)
  })
  return [
    ...imports,
    "export const slots = {",
    ...pairs,
    "}",
    `export const meta = ${JSON.stringify({ id: pack.id, fingerprint: pack.fingerprint })}`,
    "",
  ].join("\n")
}

function hostPlugin(pack: LoadedThemePackage, entrySource: string): BunPlugin {
  const packRoot = realpathSync(resolve(pack.dir))
  return {
    name: "rove-theme-host",
    setup(build) {
      build.onResolve({ filter: /^\/__rove_theme_entry__\.ts$/ }, () => ({
        path: VIRTUAL_ENTRY,
        namespace: "rove-ap-entry",
      }))
      build.onLoad({ filter: /.*/, namespace: "rove-ap-entry" }, () => ({
        contents: entrySource,
        loader: "ts",
      }))
      build.onResolve({ filter: /^react$/ }, () => ({ path: "host-react", namespace: "rove-ap-shim" }))
      build.onResolve({ filter: /^react\/jsx-(?:dev-)?runtime$/ }, () => ({
        path: "host-jsx-runtime",
        namespace: "rove-ap-shim",
      }))
      build.onResolve({ filter: /^@rove\/theme$/ }, () => ({
        path: "@rove/theme",
        namespace: "rove-ap-shim",
      }))
      build.onLoad({ filter: /.*/, namespace: "rove-ap-shim" }, (args) => {
        if (args.path === "host-react") return { contents: REACT_SHIM, loader: "js" }
        if (args.path === "host-jsx-runtime") return { contents: JSX_RUNTIME_SHIM, loader: "js" }
        return { contents: HOST_SHIM, loader: "js" }
      })
      build.onResolve({ filter: /^\./ }, (args) => {
        if (!args.importer || args.namespace === "rove-ap-shim") return undefined
        const resolved = resolve(dirname(args.importer), args.path)
        if (resolved !== packRoot && !resolved.startsWith(packRoot + sep)) {
          throw new Error(`import "${args.path}" escapes the theme package directory`)
        }
        return undefined
      })
    },
  }
}

function buildErrorMessage(err: unknown): string {
  const nested =
    err instanceof AggregateError ? err.errors.map((e) => (e instanceof Error ? e.message : String(e))) : []
  if (nested.length > 0) return [...new Set(nested)].join("; ")
  return err instanceof Error ? err.message : String(err)
}

interface BuildPosition {
  readonly file?: string
  readonly line?: number
  readonly column?: number
  readonly lineText?: string
}

function thrownPosition(err: unknown): BuildPosition | undefined {
  const errors: unknown[] = err instanceof AggregateError ? err.errors : [err]
  for (const e of errors) {
    const position = (e as { position?: BuildPosition | null } | null)?.position
    if (position?.file) return position
  }
  return undefined
}

export async function bundleThemePackage(pack: LoadedThemePackage): Promise<ThemeBundleResult> {
  const cached = bundleCache.get(pack.id)
  if (cached && cached.fingerprint === pack.fingerprint) return cached

  if (pack.components.length === 0) {
    const empty: ThemeBundleResult = {
      ok: true,
      fingerprint: pack.fingerprint,
      code: `export const slots = {}; export const meta = ${JSON.stringify({ id: pack.id, fingerprint: pack.fingerprint })};\n`,
    }
    bundleCache.set(pack.id, empty)
    return empty
  }

  const entrySource = buildEntrySource(pack)
  try {
    const built = await Bun.build({
      entrypoints: [VIRTUAL_ENTRY],
      target: "browser",
      format: "esm",
      minify: false,
      sourcemap: "inline",
      plugins: [hostPlugin(pack, entrySource)],
    })
    if (!built.success || built.outputs.length === 0) {
      const first = built.logs[0]
      const file = first?.position?.file
        ? first.position.file.replace(`${resolve(pack.dir)}${sep}`, "")
        : (pack.components[0]?.relPath ?? THEME_PACKAGE_FILE)
      const matched = pack.components.find((c) => c.relPath === file || c.absPath === first?.position?.file)
      const fail: ThemeBundleResult = {
        ok: false,
        fingerprint: pack.fingerprint,
        error: {
          id: pack.id,
          file,
          ...(matched ? { slot: matched.slot } : {}),
          ...(first?.position?.line ? { line: first.position.line } : {}),
          ...(first?.position?.column ? { column: first.position.column } : {}),
          message:
            built.logs
              .map((l) => l.message)
              .filter(Boolean)
              .join("; ") || "failed to bundle theme components",
        },
      }
      bundleCache.set(pack.id, fail)
      return fail
    }
    const code = await built.outputs[0].text()
    const ok: ThemeBundleResult = { ok: true, code, fingerprint: pack.fingerprint }
    bundleCache.set(pack.id, ok)
    return ok
  } catch (err) {
    const at = thrownPosition(err)
    const root = `${realpathSync(resolve(pack.dir))}${sep}`
    const file = at?.file?.startsWith(root) ? at.file.slice(root.length) : undefined
    const comp = pack.components.find((c) => c.relPath === file) ?? (file ? undefined : pack.components[0])
    const fail: ThemeBundleResult = {
      ok: false,
      fingerprint: pack.fingerprint,
      error: {
        id: pack.id,
        file: file ?? comp?.relPath ?? THEME_PACKAGE_FILE,
        ...(comp ? { slot: comp.slot } : {}),
        ...(file && at?.line ? { line: at.line, column: at.column } : {}),
        message: [buildErrorMessage(err), file ? at?.lineText?.trim() : ""].filter(Boolean).join(": "),
      },
    }
    bundleCache.set(pack.id, fail)
    return fail
  }
}

export function clearThemeBundleCache(): void {
  bundleCache.clear()
}

export async function serveThemeBundle(req: Request, rootDir?: string): Promise<Response | null> {
  if (req.method !== "GET" && req.method !== "HEAD") return null
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(req.url).pathname)
  } catch {
    return null
  }
  const match = BUNDLE_PATH_RE.exec(pathname)
  if (!match) return null
  const id = match[1] as string
  const noStore = { "Cache-Control": "no-store" }
  if (!isThemeName(id)) return Response.json({ error: `invalid theme name "${id}"` }, { status: 400, headers: noStore })

  const scanned = scanUserThemes(rootDir)
  const failure = scanned.errors.find((e) => e.id === id)
  if (failure) return Response.json({ error: failure }, { status: 422, headers: noStore })
  const pack = scanned.themes.find((t) => t.name === id)?.package
  if (!pack) return Response.json({ error: `theme package "${id}" not found` }, { status: 404, headers: noStore })
  const bundled = await bundleThemePackage(pack)
  if (!bundled.ok) {
    return Response.json({ error: bundled.error }, { status: 422, headers: { "Cache-Control": "no-store" } })
  }
  const etag = `"${bundled.fingerprint}"`
  const headers: Record<string, string> = {
    "Content-Type": "application/javascript; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ETag: etag,
  }
  const inm = req.headers.get("if-none-match")
  if (inm?.split(",").some((p) => p.trim() === etag || p.trim() === `W/${etag}`)) {
    return new Response(null, { status: 304, headers })
  }
  return new Response(req.method === "HEAD" ? null : bundled.code, { status: 200, headers })
}
