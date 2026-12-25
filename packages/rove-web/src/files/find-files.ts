import { type FileHit, rankFiles } from "@sma1lboy/rove-core/lib/pure/files/file-find.ts"
import { parseFileQuery } from "@sma1lboy/rove-core/lib/pure/files/file-query.ts"
import { useEffect, useMemo, useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { pathFrom } from "../browser/browser-url.ts"
import { type FilePlace, placeOf } from "../browser/file-jump.ts"
import { lastReply, useRemembered } from "../lib/remembered.ts"
import { requestErrorText } from "../lib/request-error.ts"
import { recentFiles } from "./recent-files.ts"

const TYPING_MS = 40
const MAX_ROWS = 100
const HELD_FILES = 5000
const HELD_FRESH_MS = 10_000
const ELSEWHERE = /^(?:\/|~(?:\/|$)|\.\.(?:\/|$))/

export interface FoundFile extends FileHit {
  readonly open: string
  readonly folder?: true
}

interface Listing {
  readonly typed: string
  readonly dir: string
  readonly files: readonly string[]
  readonly root?: string
}

export interface FoundFiles {
  readonly rows: readonly FoundFile[]
  readonly text: string
  readonly place?: FilePlace
  readonly dir?: string
  readonly waiting: boolean
  readonly early?: boolean
  readonly error: string | null
}

export function splitFolder(text: string, folders: boolean): { readonly dir: string; readonly rest: string } | null {
  if (!folders && !ELSEWHERE.test(text)) return null
  if (text === "~" || text === "..") return { dir: text, rest: "" }
  const cut = text.lastIndexOf("/") + 1
  return cut === 0 ? { dir: ".", rest: text } : { dir: text.slice(0, cut), rest: text.slice(cut) }
}

const inside = (typed: string, name: string): string =>
  typed === "." ? `${name}/` : `${typed.replace(/\/?$/, "/")}${name}/`

export function folderRows(listing: Listing, rest: string, folders: boolean): FoundFile[] {
  const names = listing.files.filter((name) => name.startsWith(".") === rest.startsWith("."))
  const below = names.filter((name) => name.endsWith("/")).map((name) => name.slice(0, -1))
  const isFolder = new Set(below)
  const all = folders ? below : [...below, ...names.filter((name) => !name.endsWith("/"))]
  const rank = (loose: boolean) => rankFiles(all, rest, { limit: MAX_ROWS, loose }).map((hit) => hit.path)
  const exact = rest ? rank(false) : all.slice(0, MAX_ROWS)
  const kept = exact.length > 0 ? exact : rank(true)
  return kept.map((name) =>
    isFolder.has(name)
      ? { path: name, open: inside(listing.typed, name), folder: true }
      : { path: name, open: pathFrom(`${listing.dir === "/" ? "" : listing.dir}/${name}`, listing.root) },
  )
}

interface FileList {
  readonly files: readonly string[]
  readonly truncated?: boolean
}

export function heldRows(
  list: FileList | undefined,
  text: string,
  recent: readonly string[],
  changed: Iterable<string>,
): FoundFile[] {
  if (!list || list.truncated || !text.trim()) return []
  return rankFiles(list.files, text, { recent, changed }).map((hit) => ({ ...hit, open: hit.path }))
}

export function useFoundFiles(client: BridgeClient, taskId: string, raw: string, folders: boolean): FoundFiles {
  const { text, line, column } = parseFileQuery(raw)
  const split = splitFolder(text, folders)
  const typed = split?.dir ?? null
  const [hits, setHits] = useState<{ readonly text: string; readonly rows: readonly FoundFile[] } | null>(null)
  const [listing, setListing] = useState<Listing | null>(null)
  const [failed, setFailed] = useState<{ readonly text: string; readonly error: string } | null>(null)
  const asked = useRef(false)
  const listed = useRef(new Map<string, Listing>())
  const changed = useRef(new Set<string>())
  const [small, setSmall] = useState(() => lastReply(client, "files.list", { taskId }) !== undefined)
  const held = useRemembered<FileList>(client, "files.list", small && !folders ? { taskId } : null, {
    freshMs: HELD_FRESH_MS,
  })

  useEffect(() => {
    if (typed !== null) return
    let live = true
    const find = (ignored = false) => {
      const refresh = !asked.current
      asked.current = true
      client
        .request<{ hits: FileHit[]; total: number; more?: true }>("files.find", {
          taskId,
          query: text,
          recent: recentFiles(taskId),
          refresh,
          ...(ignored ? { ignored } : {}),
        })
        .then(
          (reply) => {
            if (!live) return
            for (const hit of reply.hits) if (hit.changed) changed.current.add(hit.path)
            if (reply.total <= HELD_FILES) setSmall(true)
            setHits({ text, rows: reply.hits.map((hit) => ({ ...hit, open: hit.path })) })
            setFailed(null)
            if (reply.more && !ignored) find(true)
          },
          (err) => live && setFailed({ text, error: requestErrorText(err) }),
        )
    }
    const timer = setTimeout(find, asked.current ? TYPING_MS : 0)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [client, taskId, text, typed])

  useEffect(() => {
    if (typed === null) return
    const known = listed.current.get(typed)
    if (known) return setListing(known)
    let live = true
    client.request<Omit<Listing, "typed">>("files.browse", { taskId, dir: typed }).then(
      (reply) => {
        const next = { ...reply, typed }
        listed.current.set(typed, next)
        if (!live) return
        setListing(next)
        setFailed(null)
      },
      (err) => live && setFailed({ text: typed, error: requestErrorText(err) }),
    )
    return () => {
      live = false
    }
  }, [client, taskId, typed])

  const answered = hits?.text === text
  const early = useMemo(
    () => (answered || typed !== null ? [] : heldRows(held.value, text, recentFiles(taskId), changed.current)),
    [answered, typed, held.value, text, taskId],
  )

  const error = failed && failed.text === (typed ?? text) ? failed.error : null
  const place = placeOf(line, column)
  const asking = { text, ...(place ? { place } : {}), error }
  if (split) {
    const here = listing?.typed === split.dir ? listing : null
    return {
      ...asking,
      text: split.rest,
      rows: here && !error ? folderRows(here, split.rest, folders) : [],
      waiting: !here && !error,
      ...(here ? { dir: here.dir } : {}),
    }
  }
  return {
    ...asking,
    rows: error ? [] : early.length > 0 ? early : (hits?.rows ?? []),
    waiting: !answered && !error && (early.length === 0 || held.stale),
    early: early.length > 0,
  }
}
